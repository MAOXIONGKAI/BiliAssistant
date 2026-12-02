import { MSG } from '../core/constants.js';
import { createMessageRouter } from '../core/messageBus.js';
import {
  getCoreSettings,
  getModuleSettings,
  saveCoreSettings,
  saveModuleSettings,
  subscribeStorageChanges,
} from '../core/storage.js';
import { BACKGROUND_MODULE_INSTALLERS } from '../modules/backgroundRegistry.js';
import { MODULE_METAS } from '../modules/registry.js';

const POPUP_PATH = 'src/ui/popup/popup.html';
const OPTIONS_BASE_PATH = 'src/ui/options/options.html';

async function ensureDefaultStorage() {
  const core = await getCoreSettings(MODULE_METAS);
  await saveCoreSettings(core, MODULE_METAS);

  for (const meta of MODULE_METAS) {
    const existing = await getModuleSettings(meta.id, meta.defaultSettings || {});
    await saveModuleSettings(meta.id, existing, {
      replace: true,
      defaultSettings: meta.defaultSettings || {},
    });
  }
}

async function applyActionClickBehavior() {
  const core = await getCoreSettings(MODULE_METAS);
  const directSidePanel = core.actionBehavior === 'sidepanel';

  if (directSidePanel) {
    await chrome.action.setPopup({ popup: '' }).catch(() => {});
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  } else {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
    await chrome.action.setPopup({ popup: POPUP_PATH }).catch(() => {});
  }
}

async function openOptionsPageWithSection(section = '') {
  const baseUrl = chrome.runtime.getURL(OPTIONS_BASE_PATH);
  const targetUrl = section ? `${baseUrl}#${encodeURIComponent(section)}` : baseUrl;

  const existingTabs = await chrome.tabs.query({ url: `${baseUrl}*` });
  if (existingTabs.length > 0 && existingTabs[0].id) {
    await chrome.tabs.update(existingTabs[0].id, { url: targetUrl, active: true });
    if (existingTabs[0].windowId) {
      await chrome.windows.update(existingTabs[0].windowId, { focused: true }).catch(() => {});
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl });
}

const router = createMessageRouter();

// Register Core Handlers
// Note: `chrome.sidePanel.open` MUST be called synchronously before any `await`
// to preserve Chrome's transient user gesture from content script / popup clicks.
router.register(MSG.CORE.OPEN_SIDE_PANEL, (payload, sender) => {
  const tabId = payload?.tabId || sender.tab?.id;
  if (tabId) {
    return chrome.sidePanel.open({ tabId }).then(() => ({ ok: true }));
  }
  const windowId = payload?.windowId || sender.tab?.windowId;
  if (windowId) {
    return chrome.sidePanel.open({ windowId }).then(() => ({ ok: true }));
  }
  return { ok: false, error: '无法确定当前标签页，请点击浏览器工具栏插件图标打开侧边栏' };
});

router.register(MSG.CORE.OPEN_OPTIONS, async (payload) => {
  await openOptionsPageWithSection(payload?.section || '');
  return { ok: true };
});

router.register(MSG.CORE.SYNC_ACTION_BEHAVIOR, async () => {
  await applyActionClickBehavior();
  return { ok: true };
});

// Register Feature Module Background Handlers
for (const installModule of BACKGROUND_MODULE_INSTALLERS) {
  installModule(router, { moduleMetas: MODULE_METAS });
}

router.attach();

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaultStorage()
    .then(() => applyActionClickBehavior())
    .catch(() => {});
});

subscribeStorageChanges(({ coreChanged }) => {
  if (coreChanged) {
    applyActionClickBehavior().catch(() => {});
  }
});

// Sync behavior immediately on Service Worker wake-up
applyActionClickBehavior().catch(() => {});
