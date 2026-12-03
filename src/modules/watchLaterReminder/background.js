import { MSG } from '../../core/constants.js';
import { sendTabMessage } from '../../core/messageBus.js';
import {
  clearModuleCache,
  getCacheEntry,
  isModuleEnabled,
  setCacheEntry,
} from '../../core/storage.js';

const VISIT_STATE_KEY = 'watchLaterVisitState';
const SNOOZE_CACHE_KEY = 'snoozeMap';

let memoryVisitState = { prompted: false, claimingTabId: null, claimingAt: 0 };

async function getVisitState() {
  if (globalThis.chrome?.storage?.session) {
    const res = await chrome.storage.session.get(VISIT_STATE_KEY);
    return res[VISIT_STATE_KEY] || { prompted: false, claimingTabId: null, claimingAt: 0 };
  }
  return { ...memoryVisitState };
}

async function setVisitState(next) {
  memoryVisitState = { ...next };
  if (globalThis.chrome?.storage?.session) {
    await chrome.storage.session.set({ [VISIT_STATE_KEY]: memoryVisitState });
  }
}

async function getCleanedSnoozeMap() {
  const entry = await getCacheEntry('watchLaterReminder', SNOOZE_CACHE_KEY);
  const rawMap = entry?.map || {};
  const now = Date.now();
  const cleaned = {};
  let dirty = false;

  for (const [k, until] of Object.entries(rawMap)) {
    if (Number(until) > now) {
      cleaned[k] = Number(until);
    } else {
      dirty = true;
    }
  }

  if (dirty) {
    await setCacheEntry('watchLaterReminder', SNOOZE_CACHE_KEY, { map: cleaned }, 5);
  }
  return cleaned;
}

async function resetVisitIfNoBiliTabsRemain() {
  if (!globalThis.chrome?.tabs?.query) return;
  try {
    const biliTabs = await chrome.tabs.query({ url: '*://*.bilibili.com/*' });
    if (biliTabs.length === 0) {
      await setVisitState({ prompted: false, claimingTabId: null, claimingAt: 0 });
    }
  } catch {
    // Ignore query errors
  }
}

export function registerWatchLaterBackground(router, { moduleMetas = [] } = {}) {
  /**
   * Coordinate once-per-visit prompting across multiple Bilibili tabs:
   * - `stage: 'acquire'`: returns `{ allowed: true }` to at most one tab per Bilibili session.
   * - `stage: 'commit'`: marks this Bilibili visit as completed once login + scan succeeded.
   * - `stage: 'release'`: releases the claim if user was not logged in yet.
   */
  router.register(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, async (payload, sender) => {
    const enabled = await isModuleEnabled('watchLaterReminder', moduleMetas);
    if (!enabled) return { ok: true, allowed: false };

    const tabId = payload?.tabId || sender?.tab?.id || null;
    const stage = payload?.stage || 'acquire';
    const state = await getVisitState();
    const now = Date.now();

    if (stage === 'commit') {
      await setVisitState({ prompted: true, claimingTabId: null, claimingAt: now });
      return { ok: true };
    }

    if (stage === 'release') {
      if (state.claimingTabId === tabId) {
        await setVisitState({ prompted: false, claimingTabId: null, claimingAt: 0 });
      }
      return { ok: true };
    }

    // stage === 'acquire'
    if (state.prompted) {
      return { ok: true, allowed: false };
    }

    // Prevent concurrent race when multiple Bilibili tabs open simultaneously (15s claim lease)
    if (state.claimingTabId && state.claimingTabId !== tabId && now - state.claimingAt < 15000) {
      return { ok: true, allowed: false };
    }

    await setVisitState({ prompted: false, claimingTabId: tabId, claimingAt: now });
    const snoozeMap = await getCleanedSnoozeMap();
    return { ok: true, allowed: true, snoozeMap };
  });

  router.register(MSG.WATCH_LATER.GET_SNOOZE_MAP, async () => {
    const snoozeMap = await getCleanedSnoozeMap();
    return { ok: true, snoozeMap, count: Object.keys(snoozeMap).length };
  });

  router.register(MSG.WATCH_LATER.SNOOZE_VIDEO, async (payload) => {
    const key = String(payload?.key || '').trim();
    if (!key) return { ok: false, error: '缺少视频标识' };

    const hours = Math.max(1, Number(payload?.snoozeHours) || 24);
    const snoozeMap = await getCleanedSnoozeMap();
    snoozeMap[key] = Date.now() + hours * 3600 * 1000;
    await setCacheEntry('watchLaterReminder', SNOOZE_CACHE_KEY, { map: snoozeMap }, 5);
    return { ok: true, snoozeUntil: snoozeMap[key] };
  });

  router.register(MSG.WATCH_LATER.CLEAR_SNOOZES, async () => {
    await clearModuleCache('watchLaterReminder');
    return { ok: true };
  });

  router.register(MSG.WATCH_LATER.TRIGGER_NOW, async () => {
    if (!globalThis.chrome?.tabs?.query) return { ok: false };
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (activeTab?.id && activeTab.url?.includes('bilibili.com/')) {
      const res = await sendTabMessage(activeTab.id, MSG.WATCH_LATER.TRIGGER_NOW, {
        force: true,
      }).catch(() => null);
      return res || { ok: false, error: '请先刷新当前 B 站页面后再试' };
    }

    // Reset visit flag and open Bilibili homepage so it scans right after loading
    await setVisitState({ prompted: false, claimingTabId: null, claimingAt: 0 });
    await chrome.tabs.create({ url: 'https://www.bilibili.com/' });
    return { ok: true, openedNewTab: true };
  });

  if (globalThis.chrome?.tabs?.onRemoved) {
    chrome.tabs.onRemoved.addListener(() => {
      resetVisitIfNoBiliTabsRemain();
    });
  }

  if (globalThis.chrome?.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
      if (changeInfo.url && !changeInfo.url.includes('bilibili.com')) {
        resetVisitIfNoBiliTabsRemain();
      }
    });
  }
}
