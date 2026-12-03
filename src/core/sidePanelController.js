import { SIDEPANEL_PORT_NAME } from './constants.js';

/**
 * Manages per-window SidePanel open/close state via live Port connections.
 * Ensures `toggle()` and `open()` invoke `sidePanelApi.open(...)` synchronously
 * on the caller's stack frame so Chrome's transient user-gesture is preserved.
 */
export function createSidePanelController({
  sidePanelApi = globalThis.chrome?.sidePanel,
  onWindowStateChange = null,
} = {}) {
  const openPorts = new Map();

  function notifyState(windowId, open) {
    if (Number.isFinite(windowId)) {
      onWindowStateChange?.(windowId, Boolean(open));
    }
  }

  function handlePortConnect(port) {
    if (!port || port.name !== SIDEPANEL_PORT_NAME) return;
    let boundWindowId = null;

    port.onMessage.addListener((msg) => {
      if (msg?.type === 'REGISTER_WINDOW' && Number.isFinite(msg.windowId)) {
        boundWindowId = msg.windowId;
        openPorts.set(boundWindowId, port);
        notifyState(boundWindowId, true);
      }
    });

    port.onDisconnect.addListener(() => {
      if (boundWindowId !== null && openPorts.get(boundWindowId) === port) {
        openPorts.delete(boundWindowId);
        notifyState(boundWindowId, false);
      }
    });
  }

  function openSync(payload, sender) {
    const tabId = payload?.tabId || sender?.tab?.id;
    if (tabId && sidePanelApi?.open) {
      return sidePanelApi.open({ tabId }).then(() => ({ ok: true, action: 'opened' }));
    }
    const windowId = payload?.windowId || sender?.tab?.windowId;
    if (windowId && sidePanelApi?.open) {
      return sidePanelApi.open({ windowId }).then(() => ({ ok: true, action: 'opened' }));
    }
    return { ok: false, error: '无法确定当前标签页，请点击浏览器工具栏插件图标打开侧边栏' };
  }

  function toggleSync(payload, sender) {
    const windowId = payload?.windowId || sender?.tab?.windowId;
    const activePort = Number.isFinite(windowId) ? openPorts.get(windowId) : null;

    if (activePort) {
      openPorts.delete(windowId);
      try {
        activePort.postMessage({ type: 'CLOSE_SIDE_PANEL' });
      } catch {
        // Ignore if port is already closing
      }
      if (Number.isFinite(windowId) && typeof sidePanelApi?.close === 'function') {
        sidePanelApi.close({ windowId }).catch(() => {});
      }
      notifyState(windowId, false);
      return { ok: true, action: 'closed' };
    }

    return openSync(payload, sender);
  }

  function isOpenInWindow(windowId) {
    return openPorts.has(windowId);
  }

  return {
    handlePortConnect,
    openSync,
    toggleSync,
    isOpenInWindow,
  };
}
