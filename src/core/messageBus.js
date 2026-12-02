/**
 * Lightweight, structured message bus for communication between Background,
 * Content Scripts, Popup, SidePanel, and Options pages.
 */

export function createMessageRouter() {
  const handlers = new Map();

  function register(type, handler) {
    if (handlers.has(type)) {
      throw new Error(`Duplicate message handler registered for "${type}"`);
    }
    handlers.set(type, handler);
    return () => handlers.delete(type);
  }

  function handleIncoming(msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string') return false;
    const handler = handlers.get(msg.type);
    if (!handler) return false;

    // IMPORTANT: Invoke `handler` synchronously on the current call stack tick
    // so Chrome APIs requiring transient user-gesture activation (such as
    // `chrome.sidePanel.open`) execute before the `onMessage` gesture scope expires.
    let rawResult;
    try {
      rawResult = handler(msg.payload ?? msg, sender);
    } catch (syncErr) {
      sendResponse({
        ok: false,
        error: syncErr instanceof Error ? syncErr.message : String(syncErr),
      });
      return false;
    }

    Promise.resolve(rawResult)
      .then((result) => {
        if (result && typeof result === 'object' && 'ok' in result) {
          sendResponse(result);
        } else if (result && typeof result === 'object') {
          sendResponse({ ok: true, ...result });
        } else {
          sendResponse({ ok: true, data: result });
        }
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });

    return true; // Keep message channel open for async response
  }

  function attach() {
    if (!globalThis.chrome?.runtime?.onMessage) return () => {};
    globalThis.chrome.runtime.onMessage.addListener(handleIncoming);
    return () => globalThis.chrome.runtime.onMessage.removeListener(handleIncoming);
  }

  return {
    register,
    handleIncoming,
    attach,
  };
}

export async function sendRuntimeMessage(type, payload = {}) {
  if (!globalThis.chrome?.runtime?.sendMessage) return null;
  return globalThis.chrome.runtime.sendMessage({ type, ...payload, payload });
}

export function notifyRuntime(type, payload = {}) {
  if (!globalThis.chrome?.runtime?.sendMessage) return;
  globalThis.chrome.runtime.sendMessage({ type, ...payload, payload }).catch(() => {});
}

export async function sendTabMessage(tabId, type, payload = {}) {
  if (!tabId || !globalThis.chrome?.tabs?.sendMessage) return null;
  return globalThis.chrome.tabs.sendMessage(tabId, { type, ...payload, payload });
}

export function notifyTab(tabId, type, payload = {}) {
  if (!tabId || !globalThis.chrome?.tabs?.sendMessage) return;
  globalThis.chrome.tabs.sendMessage(tabId, { type, ...payload, payload }).catch(() => {});
}
