import { MSG } from '../../core/constants.js';
import { notifyRuntime, sendRuntimeMessage } from '../../core/messageBus.js';
import { getModuleSettings } from '../../core/storage.js';
import {
  DEFAULT_WATCH_LATER_SETTINGS,
  normalizeWatchLaterSettings,
} from './meta.js';
import {
  checkBiliLoginStatus,
  deleteFromWatchLater,
  extractCsrfFromCookie,
  fetchWatchLaterList,
  selectOverdueWatchLaterItems,
} from './watchLaterService.js';

const HOST_ID = 'ba-watchlater-reminder-host';

export function createWatchLaterContentModule() {
  let mounted = false;
  let scanTimer = null;
  let messageListener = null;

  function removeReminderCard() {
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
  }

  function renderReminderCard({ items, totalOverdueCount, settings }) {
    removeReminderCard();
    if (!mounted || !items || items.length === 0) return;

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'position:fixed;top:72px;right:20px;z-index:2147483645;max-width:calc(100vw - 32px);';
    const shadow = host.attachShadow({ mode: 'open' });

    let remainingCount = items.length;

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; }
        .panel {
          width: 410px;
          max-width: 100%;
          max-height: calc(100vh - 96px);
          display: flex;
          flex-direction: column;
          background: rgba(24, 25, 30, 0.96);
          backdrop-filter: blur(14px);
          color: #f3f4f6;
          border: 1px solid rgba(251, 114, 153, 0.38);
          border-radius: 14px;
          box-shadow: 0 14px 40px rgba(0, 0, 0, 0.42);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          overflow: hidden;
          animation: slideIn 0.22s ease-out;
        }
        @keyframes slideIn {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
          padding: 13px 15px 11px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.09);
          background: linear-gradient(135deg, rgba(251, 114, 153, 0.14), rgba(35, 173, 229, 0.08));
        }
        .title-row {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 14.5px;
          font-weight: 700;
          color: #ffffff;
        }
        .sub {
          margin-top: 3px;
          font-size: 12px;
          color: #cbd5e1;
          line-height: 1.4;
        }
        .head-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
        .icon-btn {
          border: none;
          background: rgba(255, 255, 255, 0.08);
          color: #d1d5db;
          width: 26px;
          height: 26px;
          border-radius: 7px;
          font-size: 13px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s, color 0.15s;
        }
        .icon-btn:hover {
          background: rgba(255, 255, 255, 0.18);
          color: #ffffff;
        }
        .list {
          padding: 10px 12px 12px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .item {
          background: rgba(255, 255, 255, 0.045);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 10px;
          padding: 10px;
          display: flex;
          flex-direction: column;
          gap: 9px;
          transition: opacity 0.18s ease, transform 0.18s ease;
        }
        .item.removing {
          opacity: 0;
          transform: translateX(14px);
        }
        .top {
          display: flex;
          gap: 10px;
        }
        .cover-wrap {
          position: relative;
          width: 96px;
          height: 60px;
          border-radius: 6px;
          overflow: hidden;
          background: #272a34;
          flex-shrink: 0;
        }
        .cover {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .dur {
          position: absolute;
          right: 4px;
          bottom: 4px;
          padding: 1px 5px;
          border-radius: 4px;
          background: rgba(0, 0, 0, 0.72);
          color: #fff;
          font-size: 10.5px;
        }
        .meta {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .v-title {
          font-size: 13px;
          font-weight: 600;
          line-height: 1.35;
          color: #f9fafb;
          text-decoration: none;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .v-title:hover {
          color: #fb7299;
        }
        .v-info {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
          margin-top: 4px;
          font-size: 11.5px;
          color: #9ca3af;
        }
        .author {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .age-pill {
          flex-shrink: 0;
          padding: 1px 7px;
          border-radius: 999px;
          background: rgba(245, 158, 11, 0.18);
          color: #fcd34d;
          font-size: 11px;
          font-weight: 600;
        }
        .actions {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          gap: 7px;
        }
        .btn {
          height: 29px;
          border-radius: 7px;
          border: 1px solid transparent;
          font-family: inherit;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
        }
        .btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .btn-now {
          background: #fb7299;
          color: #ffffff;
        }
        .btn-now:hover:not(:disabled) {
          background: #fc8bab;
        }
        .btn-later {
          background: rgba(35, 173, 229, 0.15);
          border-color: rgba(35, 173, 229, 0.35);
          color: #7dd3fc;
        }
        .btn-later:hover:not(:disabled) {
          background: rgba(35, 173, 229, 0.28);
          color: #fff;
        }
        .btn-drop {
          background: rgba(255, 255, 255, 0.06);
          border-color: rgba(255, 255, 255, 0.12);
          color: #d1d5db;
        }
        .btn-drop:hover:not(:disabled) {
          background: rgba(239, 68, 68, 0.2);
          border-color: rgba(239, 68, 68, 0.45);
          color: #fca5a5;
        }
        .err-tip {
          font-size: 11.5px;
          color: #fca5a5;
        }
        .done-box {
          padding: 22px 16px;
          text-align: center;
          font-size: 13px;
          color: #a7f3d0;
          font-weight: 600;
        }
      </style>
      <div class="panel">
        <div class="header">
          <div>
            <div class="title-row">
              <span>🗂️ 稍后再看积压提醒</span>
            </div>
            <div class="sub" id="hdr-sub"></div>
          </div>
          <div class="head-actions">
            <button type="button" class="icon-btn" id="btn-cfg" title="调整提醒天数与策略">⚙️</button>
            <button type="button" class="icon-btn" id="btn-close" title="本次暂不处理">✕</button>
          </div>
        </div>
        <div class="list" id="items-list"></div>
      </div>
    `;

    const hdrSub = shadow.getElementById('hdr-sub');
    const itemsList = shadow.getElementById('items-list');
    const dayDesc = settings.staleDays > 0 ? `放入满 ${settings.staleDays} 天` : '当前收藏夹内';
    hdrSub.textContent =
      totalOverdueCount > items.length
        ? `${dayDesc}共积压 ${totalOverdueCount} 个视频，本次优先提醒最早的 ${items.length} 个：`
        : `${dayDesc}共有 ${items.length} 个待清理视频：`;

    shadow.getElementById('btn-close').addEventListener('click', removeReminderCard);
    shadow.getElementById('btn-cfg').addEventListener('click', () => {
      notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'watchLaterReminder' });
    });

    function dismissRowElement(rowEl) {
      rowEl.classList.add('removing');
      remainingCount -= 1;
      setTimeout(() => {
        rowEl.remove();
        if (remainingCount <= 0) {
          itemsList.innerHTML = '<div class="done-box">🎉 本批稍后再看已处理完毕！</div>';
          setTimeout(removeReminderCard, 1100);
        }
      }, 170);
    }

    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'item';

      const top = document.createElement('div');
      top.className = 'top';

      const coverWrap = document.createElement('div');
      coverWrap.className = 'cover-wrap';
      if (item.pic) {
        const img = document.createElement('img');
        img.className = 'cover';
        img.src = item.pic;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        coverWrap.appendChild(img);
      }
      if (item.duration) {
        const dur = document.createElement('span');
        dur.className = 'dur';
        dur.textContent = item.duration;
        coverWrap.appendChild(dur);
      }

      const meta = document.createElement('div');
      meta.className = 'meta';

      const titleLink = document.createElement('a');
      titleLink.className = 'v-title';
      titleLink.href = item.url;
      titleLink.target = '_blank';
      titleLink.rel = 'noopener noreferrer';
      titleLink.title = item.title;
      titleLink.textContent = item.title;

      const infoRow = document.createElement('div');
      infoRow.className = 'v-info';

      const authorSpan = document.createElement('span');
      authorSpan.className = 'author';
      authorSpan.textContent = item.author;

      const agePill = document.createElement('span');
      agePill.className = 'age-pill';
      agePill.textContent = item.addedLabel;

      infoRow.append(authorSpan, agePill);
      meta.append(titleLink, infoRow);
      top.append(coverWrap, meta);

      const actions = document.createElement('div');
      actions.className = 'actions';

      const btnNow = document.createElement('button');
      btnNow.type = 'button';
      btnNow.className = 'btn btn-now';
      btnNow.textContent = '▶️ 现在看';

      const btnLater = document.createElement('button');
      btnLater.type = 'button';
      btnLater.className = 'btn btn-later';
      btnLater.textContent = '⏳ 待会儿看';

      const btnDrop = document.createElement('button');
      btnDrop.type = 'button';
      btnDrop.className = 'btn btn-drop';
      btnDrop.textContent = '🗑️ 不会再看';

      const errTip = document.createElement('div');
      errTip.className = 'err-tip';
      errTip.hidden = true;

      const setButtonsDisabled = (disabled) => {
        btnNow.disabled = disabled;
        btnLater.disabled = disabled;
        btnDrop.disabled = disabled;
      };

      // 1. 现在看: Open video in new tab (+ optionally remove from WatchLater)
      btnNow.addEventListener('click', async () => {
        setButtonsDisabled(true);
        window.open(item.url, '_blank', 'noopener,noreferrer');
        if (settings.removeOnWatchNow !== false) {
          const csrf = extractCsrfFromCookie(document.cookie);
          if (csrf) {
            await deleteFromWatchLater({ aid: item.aid, bvid: item.bvid, csrf }).catch(() => {});
          }
        }
        dismissRowElement(row);
      });

      // 2. 待会儿看: Keep in WatchLater, snooze reminder for configured hours
      btnLater.addEventListener('click', async () => {
        setButtonsDisabled(true);
        await sendRuntimeMessage(MSG.WATCH_LATER.SNOOZE_VIDEO, {
          key: item.key,
          snoozeHours: settings.snoozeHours,
        });
        dismissRowElement(row);
      });

      // 3. 不会再看: Delete from Bilibili WatchLater list permanently
      btnDrop.addEventListener('click', async () => {
        setButtonsDisabled(true);
        errTip.hidden = true;
        const origLabel = btnDrop.textContent;
        btnDrop.textContent = '移出中...';
        try {
          const csrf = extractCsrfFromCookie(document.cookie);
          await deleteFromWatchLater({ aid: item.aid, bvid: item.bvid, csrf });
          dismissRowElement(row);
        } catch (err) {
          setButtonsDisabled(false);
          btnDrop.textContent = origLabel;
          errTip.textContent = err instanceof Error ? err.message : '移出失败';
          errTip.hidden = false;
        }
      });

      actions.append(btnNow, btnLater, btnDrop);
      row.append(top, actions, errTip);
      itemsList.appendChild(row);
    }

    document.body.appendChild(host);
  }

  async function runCheck({ force = false } = {}) {
    if (!mounted) return { ok: false };

    let snoozeMap = {};
    if (!force) {
      const claim = await sendRuntimeMessage(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, {
        stage: 'acquire',
      });
      if (!claim?.allowed) {
        return { ok: true, skipped: true };
      }
      snoozeMap = claim.snoozeMap || {};
    } else {
      const snoozeRes = await sendRuntimeMessage(MSG.WATCH_LATER.GET_SNOOZE_MAP);
      snoozeMap = snoozeRes?.snoozeMap || {};
    }

    try {
      const login = await checkBiliLoginStatus();
      if (!mounted) return { ok: false };

      if (!login.isLogin) {
        if (!force) {
          await sendRuntimeMessage(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'release' });
        }
        return { ok: false, error: '当前未登录 B 站账号' };
      }

      const rawSettings = await getModuleSettings(
        'watchLaterReminder',
        DEFAULT_WATCH_LATER_SETTINGS
      );
      const settings = normalizeWatchLaterSettings(rawSettings);

      const wl = await fetchWatchLaterList();
      if (!mounted) return { ok: false };

      if (wl.notLoggedIn) {
        if (!force) {
          await sendRuntimeMessage(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'release' });
        }
        return { ok: false, error: '当前未登录 B 站账号' };
      }

      // Mark this Bilibili visit as checked so subsequent tab navigations don't nag repeatedly
      if (!force) {
        await sendRuntimeMessage(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'commit' });
      }

      const { totalOverdueCount, selectedItems } = selectOverdueWatchLaterItems(wl.list, {
        staleDays: settings.staleDays,
        maxItems: settings.maxItemsPerVisit,
        snoozeMap,
        skipViewed: settings.skipViewed,
      });

      if (selectedItems.length > 0) {
        renderReminderCard({
          items: selectedItems,
          totalOverdueCount,
          settings,
        });
      } else if (force) {
        return {
          ok: true,
          empty: true,
          message: `暂无超过 ${settings.staleDays} 天的待提醒稍后再看视频`,
        };
      }

      return { ok: true, shown: selectedItems.length };
    } catch (err) {
      if (!force) {
        await sendRuntimeMessage(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'release' });
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : '扫描稍后再看失败',
      };
    }
  }

  return {
    id: 'watchLaterReminder',

    matches(url) {
      return url.hostname === 'www.bilibili.com';
    },

    mount() {
      if (mounted) return;
      mounted = true;

      messageListener = (msg, _sender, sendResponse) => {
        if (!mounted || !msg?.type) return false;
        if (msg.type === MSG.WATCH_LATER.TRIGGER_NOW) {
          runCheck({ force: true }).then((res) => sendResponse(res));
          return true;
        }
        return false;
      };
      chrome.runtime.onMessage.addListener(messageListener);

      // Delay slightly after initial page render so Bilibili settles cleanly
      scanTimer = setTimeout(() => {
        runCheck({ force: false });
      }, 1200);
    },

    onUrlChange() {
      // If user just logged in during SPA navigation before a scan committed, `runCheck` will check once
      if (!mounted) return;
      runCheck({ force: false });
    },

    onSettingsChange() {
      // Settings take effect on next check or manual trigger
    },

    unmount() {
      if (!mounted) return;
      mounted = false;

      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }

      if (messageListener) {
        chrome.runtime.onMessage.removeListener(messageListener);
        messageListener = null;
      }

      removeReminderCard();
    },
  };
}
