import { MSG } from '../../../core/constants.js';
import { sendRuntimeMessage } from '../../../core/messageBus.js';
import { getModuleSettings, saveModuleSettings } from '../../../core/storage.js';
import {
  DEFAULT_WATCH_LATER_SETTINGS,
  MAX_REMINDER_ITEMS_CAP,
  normalizeWatchLaterSettings,
} from '../../../modules/watchLaterReminder/meta.js';

export const watchLaterPanel = {
  id: 'watchLaterReminder',
  title: '稍后再看提醒',
  icon: '🗂️',

  async render(container, { showToast }) {
    container.replaceChildren();
    const raw = await getModuleSettings('watchLaterReminder', DEFAULT_WATCH_LATER_SETTINGS);
    let settings = normalizeWatchLaterSettings(raw);
    const snoozeInfo = await sendRuntimeMessage(MSG.WATCH_LATER.GET_SNOOZE_MAP);
    const snoozeCount = snoozeInfo?.count || 0;

    const header = document.createElement('div');
    header.className = 'page-header';
    header.innerHTML = `
      <div>
        <h1>🗂️ 稍后再看积压提醒（WatchLaterReminder）</h1>
        <p class="page-desc">每次登录进入 B 站时自动扫描「稍后再看」收藏夹中积压已久的视频（单次最多提醒 5 个），帮你快速分流清理。</p>
      </div>
      <div class="header-actions">
        <button type="button" id="wl-trigger-btn" class="btn btn-primary">🔍 立即在 B 站触发提醒</button>
      </div>
    `;
    container.appendChild(header);

    const card = document.createElement('form');
    card.className = 'card form-stack';
    card.innerHTML = `
      <div class="card-section-title">提醒阈值与单次数量</div>

      <div class="two-col">
        <div class="field">
          <label for="wl-stale-days">放入超过多少天后开始提醒（0 - 365 天）</label>
          <input id="wl-stale-days" type="number" min="0" max="365" step="1" required />
          <span class="field-hint">例如设为 7 表示只提醒 7 天前放进稍后再看的视频；设为 0 则提醒收藏夹内所有视频。</span>
        </div>

        <div class="field">
          <label for="wl-max-items">每次进入 B 站最多提醒几个视频（上限 ${MAX_REMINDER_ITEMS_CAP} 个）</label>
          <select id="wl-max-items">
            <option value="1">1 个</option>
            <option value="2">2 个</option>
            <option value="3">3 个</option>
            <option value="4">4 个</option>
            <option value="5">5 个（推荐上限）</option>
          </select>
          <span class="field-hint">即使稍后再看积压上百个视频，每次访问也只挑最早放入的前几个，避免打扰。</span>
        </div>
      </div>

      <div class="field">
        <label for="wl-snooze-hours">点击「⏳ 待会儿看」后延后提醒时长</label>
        <select id="wl-snooze-hours">
          <option value="6">6 小时后再提醒</option>
          <option value="12">12 小时后再提醒</option>
          <option value="24">24 小时（1 天）后再提醒</option>
          <option value="72">72 小时（3 天）后再提醒</option>
          <option value="168">168 小时（7 天）后再提醒</option>
        </select>
      </div>

      <div class="card-section-title" style="margin-top: 0.35rem; margin-bottom: 0;">动作与筛选偏好</div>

      <label class="check-row">
        <input id="wl-remove-on-watch" type="checkbox" />
        <span>点击「▶️ 现在看」在新标签页打开视频后，自动将其移出稍后再看列表</span>
      </label>

      <label class="check-row">
        <input id="wl-skip-viewed" type="checkbox" />
        <span>扫描时自动跳过已在稍后再看中标记为「已观看」的视频</span>
      </label>

      <div style="display:flex; gap:0.65rem; flex-wrap:wrap; align-items:center;">
        <button type="submit" class="btn btn-primary">💾 保存提醒设置</button>
        <button type="button" id="wl-clear-snooze" class="btn btn-ghost">
          🔄 清空「待会儿看」延后记录（当前 ${snoozeCount} 条）
        </button>
      </div>
    `;
    container.appendChild(card);

    const staleDaysInput = card.querySelector('#wl-stale-days');
    const maxItemsSelect = card.querySelector('#wl-max-items');
    const snoozeSelect = card.querySelector('#wl-snooze-hours');
    const removeOnWatchCb = card.querySelector('#wl-remove-on-watch');
    const skipViewedCb = card.querySelector('#wl-skip-viewed');
    const clearSnoozeBtn = card.querySelector('#wl-clear-snooze');

    staleDaysInput.value = String(settings.staleDays);
    maxItemsSelect.value = String(settings.maxItemsPerVisit);
    snoozeSelect.value = String(settings.snoozeHours);
    if (!snoozeSelect.value) {
      snoozeSelect.value = '24';
    }
    removeOnWatchCb.checked = settings.removeOnWatchNow !== false;
    skipViewedCb.checked = Boolean(settings.skipViewed);

    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      const next = normalizeWatchLaterSettings({
        staleDays: Number(staleDaysInput.value),
        maxItemsPerVisit: Number(maxItemsSelect.value),
        snoozeHours: Number(snoozeSelect.value),
        removeOnWatchNow: removeOnWatchCb.checked,
        skipViewed: skipViewedCb.checked,
      });
      const saved = await saveModuleSettings('watchLaterReminder', next, {
        replace: true,
        defaultSettings: DEFAULT_WATCH_LATER_SETTINGS,
      });
      settings = normalizeWatchLaterSettings(saved);
      staleDaysInput.value = String(settings.staleDays);
      maxItemsSelect.value = String(settings.maxItemsPerVisit);
      showToast('稍后再看提醒设置已保存');
    });

    clearSnoozeBtn.addEventListener('click', async () => {
      await sendRuntimeMessage(MSG.WATCH_LATER.CLEAR_SNOOZES);
      clearSnoozeBtn.textContent = '🔄 清空「待会儿看」延后记录（当前 0 条）';
      showToast('已清空所有延后提醒记录');
    });

    header.querySelector('#wl-trigger-btn').addEventListener('click', async () => {
      const res = await sendRuntimeMessage(MSG.WATCH_LATER.TRIGGER_NOW);
      if (res?.openedNewTab) {
        showToast('已打开 B 站首页并将自动扫描稍后再看');
      } else if (res?.empty) {
        showToast(res.message || '当前没有符合积压天数的视频');
      } else if (res?.ok) {
        showToast(`已在当前 B 站标签页弹出提醒（共 ${res.shown || 0} 条）`);
      } else {
        showToast(res?.error || '触发失败，请确认已打开并登录 B 站');
      }
    });
  },
};
