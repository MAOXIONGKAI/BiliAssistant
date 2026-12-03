import { MSG } from '../../core/constants.js';
import { notifyRuntime } from '../../core/messageBus.js';
import { getModuleSettings } from '../../core/storage.js';
import { DEFAULT_AI_SUMMARY_SETTINGS } from './meta.js';
import {
  extractVideoFromUrl,
  isSupportedVideoUrl,
  parseVideoIdentifier,
} from './videoExtractor.js';

const FAB_HOST_ID = 'ba-aisummary-fab-host';

export function createAiSummaryContentModule() {
  let mounted = false;
  let currentVideoKey = null;
  let playNotifiedForKey = null;
  let fabBtnEl = null;
  let fabStatusEl = null;
  let fabDotEl = null;
  let isPanelOpen = false;
  let lastFabState = { state: 'ready', text: 'AI 总结' };
  let playListener = null;
  let messageListener = null;
  let initialTimer = null;

  function updateFabState(state, text) {
    lastFabState = { state: state || 'ready', text: text || 'AI 总结' };
    if (!fabStatusEl || !fabDotEl) return;
    fabStatusEl.textContent = lastFabState.text;
    fabDotEl.className = `dot ${lastFabState.state}`;
  }

  function updateFabPanelOpen(open) {
    isPanelOpen = Boolean(open);
    if (!fabBtnEl) return;
    fabBtnEl.classList.toggle('is-open', isPanelOpen);
    fabBtnEl.title = isPanelOpen
      ? '再次点击收起 AI 总结侧边栏'
      : '打开 BiliAssistant AI 总结侧边栏';
  }

  function removeFloatingButton() {
    const existing = document.getElementById(FAB_HOST_ID);
    if (existing) existing.remove();
    fabBtnEl = null;
    fabDotEl = null;
    fabStatusEl = null;
  }

  function injectFloatingButton() {
    if (document.getElementById(FAB_HOST_ID)) return;

    const host = document.createElement('div');
    host.id = FAB_HOST_ID;
    host.style.cssText = 'position:fixed;right:20px;bottom:84px;z-index:2147483640;';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        .fab {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px 14px;
          border-radius: 999px;
          border: 1px solid rgba(251, 114, 153, 0.35);
          background: rgba(24, 24, 28, 0.92);
          backdrop-filter: blur(10px);
          color: #fff;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
          transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
          user-select: none;
        }
        .fab:hover,
        .fab.is-open {
          border-color: #FB7299;
          box-shadow: 0 8px 24px rgba(251, 114, 153, 0.28);
        }
        .fab:hover {
          transform: translateY(-2px);
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #9ca3af;
          flex-shrink: 0;
        }
        .dot.ready { background: #23ADE5; }
        .dot.loading {
          background: #FB7299;
          animation: pulse 1s infinite ease-in-out;
        }
        .dot.done { background: #10b981; }
        .dot.error { background: #ef4444; }
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(1.3); }
        }
      </style>
      <button class="fab" id="fab-btn" title="打开 BiliAssistant AI 总结侧边栏">
        <span class="dot ${lastFabState.state}" id="fab-dot"></span>
        <span id="fab-text">${lastFabState.text}</span>
      </button>
    `;

    fabDotEl = shadow.getElementById('fab-dot');
    fabStatusEl = shadow.getElementById('fab-text');
    fabBtnEl = shadow.getElementById('fab-btn');
    updateFabPanelOpen(isPanelOpen);
    fabBtnEl.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: MSG.CORE.TOGGLE_SIDE_PANEL }).catch(() => {});
    });

    document.body.appendChild(host);
  }

  async function syncFabVisibility() {
    if (!mounted) return;
    const settings = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);
    if (!mounted) return;
    if (settings.showFloatingButton !== false) {
      injectFloatingButton();
    } else {
      removeFloatingButton();
    }
  }

  async function notifyVideoState(triggeredByPlay = false) {
    if (!mounted) return;
    const idInfo = parseVideoIdentifier(location.href);
    if (!idInfo) return;

    await syncFabVisibility();
    if (!mounted) return;

    const videoEl = document.querySelector('video');
    const isPlaying = Boolean(videoEl && !videoEl.paused && !videoEl.ended);

    if (currentVideoKey !== idInfo.key) {
      currentVideoKey = idInfo.key;
      playNotifiedForKey = null;
      updateFabState('ready', 'AI 总结');
    }

    if (triggeredByPlay && playNotifiedForKey === idInfo.key) {
      return;
    }
    if (triggeredByPlay || isPlaying) {
      playNotifiedForKey = idInfo.key;
    }

    try {
      const videoData = await extractVideoFromUrl(location.href);
      if (!mounted || !videoData) return;
      notifyRuntime(MSG.AI_SUMMARY.VIDEO_DETECTED, {
        videoData,
        isPlaying: triggeredByPlay || isPlaying,
      });
    } catch (err) {
      if (!mounted) return;
      notifyRuntime(MSG.AI_SUMMARY.VIDEO_EXTRACT_ERROR, {
        error: err instanceof Error ? err.message : String(err),
        url: location.href,
      });
    }
  }

  return {
    id: 'aiSummary',

    matches(url) {
      return isSupportedVideoUrl(url);
    },

    mount() {
      if (mounted) return;
      mounted = true;
      currentVideoKey = null;
      playNotifiedForKey = null;
      lastFabState = { state: 'ready', text: 'AI 总结' };

      playListener = (e) => {
        if (e.target && e.target.tagName === 'VIDEO') {
          notifyVideoState(true);
        }
      };
      document.addEventListener('play', playListener, true);

      messageListener = (msg, _sender, sendResponse) => {
        if (!mounted || !msg?.type) return false;
        const payload = msg.payload ?? msg;

        if (msg.type === MSG.AI_SUMMARY.SEEK_VIDEO) {
          const video = document.querySelector('video');
          if (video && Number.isFinite(payload.seconds)) {
            video.currentTime = payload.seconds;
            video.play().catch(() => {});
            sendResponse({ ok: true });
          } else {
            sendResponse({ ok: false, error: '未找到视频播放器' });
          }
          return true;
        }

        if (msg.type === MSG.AI_SUMMARY.REFRESH_VIDEO_DATA) {
          extractVideoFromUrl(location.href)
            .then((videoData) => sendResponse({ ok: true, videoData }))
            .catch((err) =>
              sendResponse({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              })
            );
          return true;
        }

        if (msg.type === MSG.AI_SUMMARY.FAB_STATUS) {
          updateFabState(payload.state || 'ready', payload.text || 'AI 总结');
          return false;
        }

        if (msg.type === MSG.CORE.SIDEPANEL_STATE) {
          updateFabPanelOpen(payload.open);
          return false;
        }

        return false;
      };
      chrome.runtime.onMessage.addListener(messageListener);

      syncFabVisibility();
      initialTimer = setTimeout(() => notifyVideoState(false), 600);
    },

    onUrlChange() {
      if (!mounted) return;
      setTimeout(() => notifyVideoState(false), 350);
    },

    onSettingsChange() {
      if (!mounted) return;
      syncFabVisibility();
    },

    unmount() {
      if (!mounted) return;
      mounted = false;

      if (initialTimer) {
        clearTimeout(initialTimer);
        initialTimer = null;
      }

      if (playListener) {
        document.removeEventListener('play', playListener, true);
        playListener = null;
      }

      if (messageListener) {
        chrome.runtime.onMessage.removeListener(messageListener);
        messageListener = null;
      }

      removeFloatingButton();
      currentVideoKey = null;
      playNotifiedForKey = null;
    },
  };
}
