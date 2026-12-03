import { MSG } from '../../core/constants.js';
import { notifyRuntime, notifyTab, sendRuntimeMessage } from '../../core/messageBus.js';
import {
  getCoreSettings,
  getModuleSettings,
  saveModuleSettings,
  setModuleEnabled,
} from '../../core/storage.js';
import { mountGlobalUiZoom } from '../../core/uiScale.js';
import { isSupportedVideoUrl } from '../../modules/aiSummary/videoExtractor.js';
import { MODULE_METAS } from '../../modules/registry.js';
import {
  DEFAULT_TIME_FEED_SETTINGS,
  FALLBACK_RULE_ID,
  formatRuleTimeRanges,
  getRuleDisplayLabel,
  hasRuleContentSource,
  matchActiveRule,
  normalizeTimeFeedSettings,
} from '../../modules/timeFeed/timeMatcher.js';

const BUILTIN_POPUP_MODULE_IDS = new Set(['aiSummary', 'timeFeed']);

const btnOpenOptions = document.getElementById('btn-open-options');
const popupZoomOut = document.getElementById('popup-zoom-out');
const popupZoomReset = document.getElementById('popup-zoom-reset');
const popupZoomIn = document.getElementById('popup-zoom-in');
const cardAiSummary = document.getElementById('card-aiSummary');
const toggleAiSummary = document.getElementById('toggle-aiSummary');
const aiTabHint = document.getElementById('ai-tab-hint');
const btnOpenSidePanel = document.getElementById('btn-open-sidepanel');
const btnAiSettings = document.getElementById('btn-ai-settings');

const cardTimeFeed = document.getElementById('card-timeFeed');
const toggleTimeFeed = document.getElementById('toggle-timeFeed');
const tfCurrentTime = document.getElementById('tf-current-time');
const tfActiveBadge = document.getElementById('tf-active-badge');
const tfOverrideSelect = document.getElementById('tf-override-select');
const btnTfRefresh = document.getElementById('btn-tf-refresh');
const btnTfRules = document.getElementById('btn-tf-rules');

const extraModulesContainer = document.getElementById('extra-modules-container');

let activeTab = null;
let coreSettings = null;
let timeFeedSettings = DEFAULT_TIME_FEED_SETTINGS;

function formatNow() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function populateTimeFeedSelect() {
  tfOverrideSelect.replaceChildren();

  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = '自动按时间匹配';
  tfOverrideSelect.appendChild(autoOpt);

  const nativeOpt = document.createElement('option');
  nativeOpt.value = 'native';
  nativeOpt.textContent = '临时恢复原生首页';
  tfOverrideSelect.appendChild(nativeOpt);

  if (hasRuleContentSource(timeFeedSettings.fallbackRule)) {
    const fbOpt = document.createElement('option');
    fbOpt.value = FALLBACK_RULE_ID;
    fbOpt.textContent = `强制：${getRuleDisplayLabel(timeFeedSettings.fallbackRule)} (默认时段)`;
    tfOverrideSelect.appendChild(fbOpt);
  }

  for (const rule of timeFeedSettings.rules || []) {
    const opt = document.createElement('option');
    opt.value = rule.id;
    opt.textContent = `强制：${getRuleDisplayLabel(rule)} (${formatRuleTimeRanges(rule)})`;
    tfOverrideSelect.appendChild(opt);
  }

  tfOverrideSelect.value = timeFeedSettings.overrideRuleId || 'auto';
}

function renderExtraModules() {
  extraModulesContainer.replaceChildren();
  const extras = MODULE_METAS.filter((m) => !BUILTIN_POPUP_MODULE_IDS.has(m.id));

  for (const meta of extras) {
    const enabled = coreSettings.enabledModules[meta.id] !== false;
    const card = document.createElement('section');
    card.className = enabled ? 'module-card' : 'module-card is-disabled';

    const header = document.createElement('div');
    header.className = 'card-header';

    const wrap = document.createElement('div');
    wrap.className = 'card-title-wrap';

    const icon = document.createElement('span');
    icon.className = 'card-icon';
    icon.textContent = meta.icon || '🧩';

    const textWrap = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = meta.name;
    const sub = document.createElement('div');
    sub.className = 'card-sub';
    sub.textContent = meta.description || '';
    textWrap.appendChild(title);
    textWrap.appendChild(sub);

    wrap.appendChild(icon);
    wrap.appendChild(textWrap);

    const switchLabel = document.createElement('label');
    switchLabel.className = 'switch';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = enabled;
    cb.addEventListener('change', async () => {
      coreSettings = await setModuleEnabled(meta.id, cb.checked, MODULE_METAS);
      render();
    });
    const slider = document.createElement('span');
    slider.className = 'slider';
    switchLabel.appendChild(cb);
    switchLabel.appendChild(slider);

    header.appendChild(wrap);
    header.appendChild(switchLabel);
    card.appendChild(header);

    if (meta.id === 'watchLaterReminder' || meta.capabilities?.optionsSection !== false) {
      const body = document.createElement('div');
      body.className = 'card-body';
      const actions = document.createElement('div');
      actions.className = 'card-actions';

      if (meta.id === 'watchLaterReminder') {
        const scanBtn = document.createElement('button');
        scanBtn.type = 'button';
        scanBtn.className = 'btn btn-primary';
        scanBtn.textContent = '🔍 立即扫描稍后再看';
        scanBtn.addEventListener('click', async () => {
          await sendRuntimeMessage(MSG.WATCH_LATER.TRIGGER_NOW);
          window.close();
        });
        actions.appendChild(scanBtn);
      }

      if (meta.capabilities?.optionsSection !== false) {
        const cfgBtn = document.createElement('button');
        cfgBtn.type = 'button';
        cfgBtn.className =
          meta.id === 'watchLaterReminder' ? 'btn btn-secondary btn-compact' : 'btn btn-secondary';
        cfgBtn.textContent = '提醒设置';
        cfgBtn.addEventListener('click', () => {
          notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: meta.id });
          window.close();
        });
        actions.appendChild(cfgBtn);
      }

      body.appendChild(actions);
      card.appendChild(body);
    }

    extraModulesContainer.appendChild(card);
  }
}

function render() {
  const aiEnabled = coreSettings.enabledModules.aiSummary !== false;
  const tfEnabled = coreSettings.enabledModules.timeFeed !== false;

  // AI Summary Card
  toggleAiSummary.checked = aiEnabled;
  cardAiSummary.classList.toggle('is-disabled', !aiEnabled);

  if (!aiEnabled) {
    aiTabHint.textContent = '模块已暂停';
  } else if (activeTab?.url && isSupportedVideoUrl(activeTab.url)) {
    aiTabHint.textContent = '✓ 当前页面支持 AI 视频总结';
  } else {
    aiTabHint.textContent = '在 B 站视频页打开侧边栏即可总结';
  }

  // TimeFeed Card
  toggleTimeFeed.checked = tfEnabled;
  cardTimeFeed.classList.toggle('is-disabled', !tfEnabled);
  tfCurrentTime.textContent = formatNow();
  populateTimeFeedSelect();

  const matchedRule = tfEnabled
    ? matchActiveRule(
        timeFeedSettings.rules,
        new Date(),
        timeFeedSettings.overrideRuleId,
        timeFeedSettings.fallbackRule
      )
    : null;

  if (!tfEnabled) {
    tfActiveBadge.textContent = '模块已暂停';
    tfActiveBadge.classList.add('badge--muted');
  } else if (!matchedRule) {
    tfActiveBadge.textContent = '原生首页';
    tfActiveBadge.classList.add('badge--muted');
  } else {
    tfActiveBadge.textContent = matchedRule.isFallback
      ? `${getRuleDisplayLabel(matchedRule)} · 默认`
      : getRuleDisplayLabel(matchedRule);
    tfActiveBadge.classList.remove('badge--muted');
  }

  renderExtraModules();
}

// Event Listeners
btnOpenOptions.addEventListener('click', () => {
  notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'overview' });
  window.close();
});

btnAiSettings.addEventListener('click', () => {
  notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'aiSummary' });
  window.close();
});

btnTfRules.addEventListener('click', () => {
  notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'timeFeed' });
  window.close();
});

// Important: call chrome.sidePanel.open synchronously inside user gesture handler!
btnOpenSidePanel.addEventListener('click', () => {
  if (activeTab?.id && chrome.sidePanel?.open) {
    chrome.sidePanel
      .open({ tabId: activeTab.id })
      .then(() => window.close())
      .catch(() => {
        notifyRuntime(MSG.CORE.OPEN_SIDE_PANEL, { tabId: activeTab.id });
        window.close();
      });
  } else {
    notifyRuntime(MSG.CORE.OPEN_SIDE_PANEL, {});
    window.close();
  }
});

toggleAiSummary.addEventListener('change', async () => {
  coreSettings = await setModuleEnabled('aiSummary', toggleAiSummary.checked, MODULE_METAS);
  render();
});

toggleTimeFeed.addEventListener('change', async () => {
  coreSettings = await setModuleEnabled('timeFeed', toggleTimeFeed.checked, MODULE_METAS);
  render();
});

tfOverrideSelect.addEventListener('change', async () => {
  const saved = await saveModuleSettings(
    'timeFeed',
    { overrideRuleId: tfOverrideSelect.value },
    { defaultSettings: DEFAULT_TIME_FEED_SETTINGS }
  );
  timeFeedSettings = normalizeTimeFeedSettings(saved);
  render();
  if (activeTab?.id && activeTab.url?.startsWith('https://www.bilibili.com/')) {
    notifyTab(activeTab.id, MSG.TIME_FEED.APPLY_MODE_UPDATE);
  }
});

btnTfRefresh.addEventListener('click', () => {
  if (activeTab?.id && activeTab.url && /^https:\/\/www\.bilibili\.com\/(\?.*)?$/.test(activeTab.url)) {
    notifyTab(activeTab.id, MSG.TIME_FEED.REFRESH_FEED);
    window.close();
  } else {
    chrome.tabs.create({ url: 'https://www.bilibili.com/' });
    window.close();
  }
});

async function init() {
  await mountGlobalUiZoom({
    moduleMetas: MODULE_METAS,
    zoomOutBtn: popupZoomOut,
    zoomResetBtn: popupZoomReset,
    zoomInBtn: popupZoomIn,
  });
  const [tabs, core, tf] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    getCoreSettings(MODULE_METAS),
    getModuleSettings('timeFeed', DEFAULT_TIME_FEED_SETTINGS),
  ]);
  activeTab = tabs?.[0] || null;
  coreSettings = core;
  timeFeedSettings = normalizeTimeFeedSettings(tf);
  render();
}

init();
