import { MSG } from '../core/constants.js';
import { createMessageRouter, notifyTab } from '../core/messageBus.js';
import { createSidePanelController } from '../core/sidePanelController.js';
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

async function broadcastSidePanelStateToWindow(windowId, isOpen) {
  if (!windowId || !chrome.tabs?.query) return;
  try {
    const tabs = await chrome.tabs.query({ windowId });
    for (const tab of tabs) {
      if (tab.id) {
        notifyTab(tab.id, MSG.CORE.SIDEPANEL_STATE, { open: isOpen });
      }
    }
  } catch {
    // Ignore tab query errors
  }
}

const sidePanelController = createSidePanelController({
  onWindowStateChange: broadcastSidePanelStateToWindow,
});

if (chrome.runtime?.onConnect) {
  chrome.runtime.onConnect.addListener((port) => {
    sidePanelController.handlePortConnect(port);
  });
}

// Register Core Handlers
// Note: `chrome.sidePanel.open` MUST be called synchronously before any `await`
// to preserve Chrome's transient user gesture from content script / popup clicks.
router.register(MSG.CORE.OPEN_SIDE_PANEL, (payload, sender) => {
  return sidePanelController.openSync(payload, sender);
});

router.register(MSG.CORE.TOGGLE_SIDE_PANEL, (payload, sender) => {
  return sidePanelController.toggleSync(payload, sender);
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
