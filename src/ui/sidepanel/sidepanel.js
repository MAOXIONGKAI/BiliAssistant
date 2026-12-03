import { formatDuration } from '../../core/biliApi.js';
import { MSG, SIDEPANEL_PORT_NAME } from '../../core/constants.js';
import { escapeHtml, renderMarkdown } from '../../core/markdown.js';
import {
  notifyRuntime,
  notifyTab,
  sendRuntimeMessage,
  sendTabMessage,
} from '../../core/messageBus.js';
import {
  getCoreSettings,
  getModuleSettings,
  saveModuleSettings,
  setModuleEnabled,
  subscribeStorageChanges,
} from '../../core/storage.js';
import { mountGlobalUiZoom } from '../../core/uiScale.js';
import {
  DEFAULT_AI_SUMMARY_SETTINGS,
  MODEL_PRESETS,
} from '../../modules/aiSummary/meta.js';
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

let currentTabId = null;
let currentWindowId = null;
let isIntentionallyClosing = false;
let activeTabName = 'aiSummary';
let currentState = null;
let coreSettings = null;
let timeFeedSettings = DEFAULT_TIME_FEED_SETTINGS;

// Header & Tabs
const btnZoomOut = document.getElementById('btn-zoom-out');
const btnZoomReset = document.getElementById('btn-zoom-reset');
const btnZoomIn = document.getElementById('btn-zoom-in');
const btnToggleQuickCfg = document.getElementById('btn-toggle-quick-cfg');
const btnOpenOptions = document.getElementById('btn-open-options');
const tabBar = document.getElementById('tab-bar');
const quickCfgView = document.getElementById('quick-cfg-view');
const btnCloseQuickCfg = document.getElementById('btn-close-quick-cfg');

const tabAiSummary = document.getElementById('tab-aiSummary');
const tabTimeFeed = document.getElementById('tab-timeFeed');

// AI Summary Workspace Elements
const aiDisabledBanner = document.getElementById('ai-disabled-banner');
const btnEnableAi = document.getElementById('btn-enable-ai');
const emptyState = document.getElementById('empty-state');
const emptyDesc = document.getElementById('empty-desc');
const videoWorkspace = document.getElementById('video-workspace');
const btnRetryDetect = document.getElementById('btn-retry-detect');
const btnSummarize = document.getElementById('btn-summarize');
const btnCopy = document.getElementById('btn-copy');

const videoCover = document.getElementById('video-cover');
const videoTitle = document.getElementById('video-title');
const videoAuthor = document.getElementById('video-author');
const badgeSubtitle = document.getElementById('badge-subtitle');
const badgeDuration = document.getElementById('badge-duration');
const statusBanner = document.getElementById('status-banner');
const summaryContainer = document.getElementById('summary-container');

const qaSection = document.getElementById('qa-section');
const qaList = document.getElementById('qa-list');
const qaForm = document.getElementById('qa-form');
const qaInput = document.getElementById('qa-input');
const qaSubmit = document.getElementById('qa-submit');

// Quick Model Config Elements
const cfgProvider = document.getElementById('cfg-provider');
const openaiFields = document.getElementById('openai-fields');
const geminiFields = document.getElementById('gemini-fields');
const presetRow = document.getElementById('preset-row');
const cfgBaseUrl = document.getElementById('cfg-baseurl');
const cfgModel = document.getElementById('cfg-model');
const cfgGeminiModel = document.getElementById('cfg-gemini-model');
const cfgApiKey = document.getElementById('cfg-apikey');
const btnToggleKey = document.getElementById('btn-toggle-key');
const cfgAuto = document.getElementById('cfg-auto');
const cfgLang = document.getElementById('cfg-lang');
const cfgPrompt = document.getElementById('cfg-prompt');
const btnSaveCfg = document.getElementById('btn-save-cfg');
const cfgSavedTip = document.getElementById('cfg-saved-tip');

// TimeFeed Side Tab Elements
const spTfEnabled = document.getElementById('sp-tf-enabled');
const spTfTime = document.getElementById('sp-tf-time');
const spTfBadge = document.getElementById('sp-tf-badge');
const spTfOverride = document.getElementById('sp-tf-override');
const spTfRefresh = document.getElementById('sp-tf-refresh');
const spTfManage = document.getElementById('sp-tf-manage');

function renderPresetButtons() {
  presetRow.replaceChildren();
  for (const [key, preset] of Object.entries(MODEL_PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.textContent = preset.label;
    btn.dataset.preset = key;
    btn.addEventListener('click', () => {
      cfgBaseUrl.value = preset.baseUrl;
      cfgModel.value = preset.model;
    });
    presetRow.appendChild(btn);
  }
}

function switchTab(tabName) {
  activeTabName = tabName;
  quickCfgView.classList.add('hidden');
  tabBar.classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  tabAiSummary.classList.toggle('hidden', tabName !== 'aiSummary');
  tabTimeFeed.classList.toggle('hidden', tabName !== 'timeFeed');

  if (tabName === 'timeFeed') {
    renderTimeFeedSide();
  }
}

function showQuickCfg(show) {
  quickCfgView.classList.toggle('hidden', !show);
  tabBar.classList.toggle('hidden', show);
  if (show) {
    tabAiSummary.classList.add('hidden');
    tabTimeFeed.classList.add('hidden');
  } else {
    switchTab(activeTabName);
  }
}

function updateProviderVisibility() {
  const isGemini = cfgProvider.value === 'gemini';
  openaiFields.classList.toggle('hidden', isGemini);
  geminiFields.classList.toggle('hidden', !isGemini);
}

async function loadQuickCfg() {
  const s = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);
  cfgProvider.value = s.provider || 'openai';
  cfgBaseUrl.value = s.baseUrl || '';
  cfgModel.value = s.model || '';
  cfgGeminiModel.value = s.geminiModel || 'gemini-2.5-flash';
  cfgApiKey.value = s.apiKey || '';
  cfgAuto.checked = s.autoSummarize !== false;
  cfgLang.value = s.summaryLanguage || '简体中文';
  cfgPrompt.value = s.customPrompt || '';
  updateProviderVisibility();
}

async function saveQuickCfg() {
  await saveModuleSettings(
    'aiSummary',
    {
      provider: cfgProvider.value,
      baseUrl: cfgBaseUrl.value.trim(),
      model: cfgModel.value.trim(),
      geminiModel: cfgGeminiModel.value.trim() || 'gemini-2.5-flash',
      apiKey: cfgApiKey.value.trim(),
      autoSummarize: cfgAuto.checked,
      summaryLanguage: cfgLang.value.trim() || '简体中文',
      customPrompt: cfgPrompt.value.trim(),
    },
    { defaultSettings: DEFAULT_AI_SUMMARY_SETTINGS }
  );
  cfgSavedTip.classList.remove('hidden');
  setTimeout(() => cfgSavedTip.classList.add('hidden'), 2000);
}

function renderAiState(state) {
  currentState = state;
  const aiEnabled = coreSettings?.enabledModules?.aiSummary !== false;
  aiDisabledBanner.classList.toggle('hidden', aiEnabled);

  if (!state || !state.videoData) {
    emptyState.classList.remove('hidden');
    videoWorkspace.classList.add('hidden');
    emptyDesc.textContent =
      state?.error ||
      '请在当前标签页打开并播放任意 B 站视频（支持普通视频、分 P、番剧与稍后再看）。';
    return;
  }

  emptyState.classList.add('hidden');
  videoWorkspace.classList.remove('hidden');

  const { meta, subtitleUrl, subtitleLang } = state.videoData;
  if (meta.pic) {
    videoCover.src = meta.pic;
    videoCover.classList.remove('hidden');
  } else {
    videoCover.classList.add('hidden');
  }

  videoTitle.textContent = meta.partTitle ? `${meta.title} (${meta.partTitle})` : meta.title;
  videoAuthor.textContent = `UP主：${meta.author}`;

  if (subtitleUrl) {
    badgeSubtitle.textContent = `字幕：${subtitleLang || 'CC/AI'}`;
    badgeSubtitle.className = 'badge';
  } else {
    badgeSubtitle.textContent = '无字幕（元信息辅助）';
    badgeSubtitle.className = 'badge badge-warn';
  }

  const dur = meta.duration ? formatDuration(meta.duration) : '';
  badgeDuration.textContent = dur;
  badgeDuration.classList.toggle('hidden', !dur);

  if (state.status === 'needs_config') {
    statusBanner.textContent = state.error || '请先点击右上角「⚡ 模型」或「⚙️ 设置」配置 API Key。';
    statusBanner.className = 'status-banner info';
    statusBanner.classList.remove('hidden');
  } else if (state.status === 'error') {
    statusBanner.textContent = `❌ ${state.error || '总结失败'}`;
    statusBanner.className = 'status-banner';
    statusBanner.classList.remove('hidden');
  } else if (state.status === 'loading') {
    statusBanner.textContent = '✨ 正在提取内容并流式生成 AI 总结...';
    statusBanner.className = 'status-banner info';
    statusBanner.classList.remove('hidden');
  } else {
    statusBanner.classList.add('hidden');
  }

  if (state.status === 'loading') {
    btnSummarize.disabled = true;
    btnSummarize.textContent = '⏳ 总结中...';
  } else if (state.status === 'done') {
    btnSummarize.disabled = false;
    btnSummarize.textContent = '🔄 重新总结';
  } else {
    btnSummarize.disabled = false;
    btnSummarize.textContent = '✨ 开始总结';
  }

  btnCopy.disabled = !state.summary;

  if (state.summary) {
    summaryContainer.innerHTML = renderMarkdown(state.summary);
  } else if (state.status === 'loading') {
    summaryContainer.innerHTML = '<p class="placeholder-text">正在连接模型，请稍候...</p>';
  } else {
    summaryContainer.innerHTML =
      '<p class="placeholder-text">点击「开始总结」或直接播放视频即可自动生成 AI 总结。</p>';
  }

  if (state.status === 'done' || (state.qaHistory && state.qaHistory.length > 0)) {
    qaSection.classList.remove('hidden');
    qaList.innerHTML = '';
    for (const item of state.qaHistory || []) {
      const div = document.createElement('div');
      div.className = `qa-item ${item.role} markdown-body`;
      div.innerHTML =
        item.role === 'user'
          ? escapeHtml(item.text)
          : renderMarkdown(item.text || '思考中...');
      qaList.appendChild(div);
    }
    qaSubmit.disabled = Boolean(state.qaLoading);
  } else {
    qaSection.classList.add('hidden');
  }
}

function renderTimeFeedSide() {
  const tfEnabled = coreSettings?.enabledModules?.timeFeed !== false;
  spTfEnabled.checked = tfEnabled;

  const now = new Date();
  spTfTime.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  spTfOverride.replaceChildren();
  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = '自动按时间匹配';
  spTfOverride.appendChild(autoOpt);

  const nativeOpt = document.createElement('option');
  nativeOpt.value = 'native';
  nativeOpt.textContent = '临时恢复原生首页';
  spTfOverride.appendChild(nativeOpt);

  if (hasRuleContentSource(timeFeedSettings.fallbackRule)) {
    const fbOpt = document.createElement('option');
    fbOpt.value = FALLBACK_RULE_ID;
    fbOpt.textContent = `强制：${getRuleDisplayLabel(timeFeedSettings.fallbackRule)} (默认时段)`;
    spTfOverride.appendChild(fbOpt);
  }

  for (const rule of timeFeedSettings.rules || []) {
    const opt = document.createElement('option');
    opt.value = rule.id;
    opt.textContent = `强制：${getRuleDisplayLabel(rule)} (${formatRuleTimeRanges(rule)})`;
    spTfOverride.appendChild(opt);
  }
  spTfOverride.value = timeFeedSettings.overrideRuleId || 'auto';

  const matched = tfEnabled
    ? matchActiveRule(
        timeFeedSettings.rules,
        now,
        timeFeedSettings.overrideRuleId,
        timeFeedSettings.fallbackRule
      )
    : null;

  if (!tfEnabled) {
    spTfBadge.textContent = '已暂停';
    spTfBadge.className = 'badge badge-muted';
  } else if (!matched) {
    spTfBadge.textContent = '原生首页';
    spTfBadge.className = 'badge badge-muted';
  } else {
    spTfBadge.textContent = matched.isFallback
      ? `${getRuleDisplayLabel(matched)} · 默认`
      : getRuleDisplayLabel(matched);
    spTfBadge.className = 'badge';
  }
}

async function syncActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  currentTabId = tab.id;

  const res = await sendRuntimeMessage(MSG.AI_SUMMARY.GET_TAB_STATE, {
    tabId: currentTabId,
  });

  if (res?.state) {
    renderAiState(res.state);
    return;
  }

  if (tab.url && isSupportedVideoUrl(tab.url)) {
    try {
      const contentRes = await sendTabMessage(
        currentTabId,
        MSG.AI_SUMMARY.REFRESH_VIDEO_DATA
      );
      if (contentRes?.ok && contentRes.videoData) {
        await sendRuntimeMessage(MSG.AI_SUMMARY.VIDEO_DETECTED, {
          tabId: currentTabId,
          videoData: contentRes.videoData,
          isPlaying: false,
        });
        const retry = await sendRuntimeMessage(MSG.AI_SUMMARY.GET_TAB_STATE, {
          tabId: currentTabId,
        });
        renderAiState(retry?.state || null);
        return;
      }
    } catch {
      // Content script not ready yet
    }
  }

  renderAiState(null);
}

// Event bindings
tabBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.tab-btn');
  if (!btn?.dataset?.tab) return;
  switchTab(btn.dataset.tab);
});

btnToggleQuickCfg.addEventListener('click', () => {
  const isHidden = quickCfgView.classList.contains('hidden');
  if (isHidden) loadQuickCfg();
  showQuickCfg(isHidden);
});

btnCloseQuickCfg.addEventListener('click', () => showQuickCfg(false));

btnOpenOptions.addEventListener('click', () => {
  notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: activeTabName });
});

cfgProvider.addEventListener('change', updateProviderVisibility);

btnToggleKey.addEventListener('click', () => {
  const isPwd = cfgApiKey.type === 'password';
  cfgApiKey.type = isPwd ? 'text' : 'password';
  btnToggleKey.textContent = isPwd ? '隐藏' : '显示';
});

btnSaveCfg.addEventListener('click', saveQuickCfg);

btnEnableAi.addEventListener('click', async () => {
  coreSettings = await setModuleEnabled('aiSummary', true, MODULE_METAS);
  renderAiState(currentState);
  syncActiveTab();
});

btnRetryDetect.addEventListener('click', syncActiveTab);

btnSummarize.addEventListener('click', async () => {
  if (!currentTabId) return;
  const forceRefresh = currentState?.status === 'done';
  await sendRuntimeMessage(MSG.AI_SUMMARY.START_SUMMARY, {
    tabId: currentTabId,
    forceRefresh,
  });
});

btnCopy.addEventListener('click', async () => {
  if (!currentState?.summary) return;
  const title = currentState.videoData?.meta?.title || 'Bilibili 视频总结';
  const url = currentState.videoData?.meta?.url || '';
  const md = `# ${title}\n\n> 视频链接：${url}\n\n${currentState.summary}`;
  await navigator.clipboard.writeText(md);
  const orig = btnCopy.textContent;
  btnCopy.textContent = '✓ 已复制';
  setTimeout(() => {
    btnCopy.textContent = orig;
  }, 1500);
});

document.addEventListener('click', (e) => {
  const chip = e.target.closest('.ts-chip');
  if (!chip || !currentTabId) return;
  const seconds = parseInt(chip.dataset.seconds, 10);
  if (!Number.isFinite(seconds)) return;
  notifyTab(currentTabId, MSG.AI_SUMMARY.SEEK_VIDEO, { seconds });
});

qaForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = qaInput.value.trim();
  if (!q || !currentTabId || currentState?.qaLoading) return;
  qaInput.value = '';
  await sendRuntimeMessage(MSG.AI_SUMMARY.ASK_FOLLOWUP, {
    tabId: currentTabId,
    question: q,
  });
});

// TimeFeed Side Tab Events
spTfEnabled.addEventListener('change', async () => {
  coreSettings = await setModuleEnabled('timeFeed', spTfEnabled.checked, MODULE_METAS);
  renderTimeFeedSide();
});

spTfOverride.addEventListener('change', async () => {
  const saved = await saveModuleSettings(
    'timeFeed',
    { overrideRuleId: spTfOverride.value },
    { defaultSettings: DEFAULT_TIME_FEED_SETTINGS }
  );
  timeFeedSettings = normalizeTimeFeedSettings(saved);
  renderTimeFeedSide();
  if (currentTabId) {
    notifyTab(currentTabId, MSG.TIME_FEED.APPLY_MODE_UPDATE);
  }
});

spTfRefresh.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && tab.url && /^https:\/\/www\.bilibili\.com\/(\?.*)?$/.test(tab.url)) {
    notifyTab(tab.id, MSG.TIME_FEED.REFRESH_FEED);
  } else {
    chrome.tabs.create({ url: 'https://www.bilibili.com/' });
  }
});

spTfManage.addEventListener('click', () => {
  notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'timeFeed' });
});

// Live Updates
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === MSG.AI_SUMMARY.STATE_UPDATED) {
    const payload = msg.payload ?? msg;
    if (payload.tabId === currentTabId) {
      renderAiState(payload.state);
    }
  }
});

chrome.tabs.onActivated.addListener(() => {
  syncActiveTab();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === currentTabId && (changeInfo.url || changeInfo.status === 'complete')) {
    syncActiveTab();
  }
});

subscribeStorageChanges(async ({ coreChanged, changedModules }) => {
  if (coreChanged) {
    coreSettings = await getCoreSettings(MODULE_METAS);
    renderAiState(currentState);
    renderTimeFeedSide();
  }
  if (changedModules.has('timeFeed')) {
    const rawTf = await getModuleSettings('timeFeed', DEFAULT_TIME_FEED_SETTINGS);
    timeFeedSettings = normalizeTimeFeedSettings(rawTf);
    renderTimeFeedSide();
  }
  if (changedModules.has('aiSummary') && !quickCfgView.classList.contains('hidden')) {
    loadQuickCfg();
  }
});

function connectSidePanelLifecyclePort(windowId) {
  if (isIntentionallyClosing || !Number.isFinite(windowId) || !chrome.runtime?.connect) {
    return;
  }
  try {
    const port = chrome.runtime.connect({ name: SIDEPANEL_PORT_NAME });
    port.postMessage({ type: 'REGISTER_WINDOW', windowId });

    port.onMessage.addListener((msg) => {
      if (msg?.type === 'CLOSE_SIDE_PANEL') {
        isIntentionallyClosing = true;
        window.close();
      }
    });

    // Reconnect if MV3 Service Worker idles out while SidePanel is still open
    port.onDisconnect.addListener(() => {
      if (!isIntentionallyClosing) {
        setTimeout(() => connectSidePanelLifecyclePort(windowId), 250);
      }
    });
  } catch {
    // Ignore connection errors during extension reload
  }
}

async function init() {
  // Register SidePanel lifecycle port immediately so rapid FAB clicks can toggle right away
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then((tabs) => {
      if (tabs?.[0]?.windowId) {
        currentWindowId = tabs[0].windowId;
        connectSidePanelLifecyclePort(currentWindowId);
      }
    })
    .catch(() => {});

  renderPresetButtons();
  await mountGlobalUiZoom({
    moduleMetas: MODULE_METAS,
    zoomOutBtn: btnZoomOut,
    zoomResetBtn: btnZoomReset,
    zoomInBtn: btnZoomIn,
  });
  const [core, rawTf] = await Promise.all([
    getCoreSettings(MODULE_METAS),
    getModuleSettings('timeFeed', DEFAULT_TIME_FEED_SETTINGS),
  ]);
  coreSettings = core;
  timeFeedSettings = normalizeTimeFeedSettings(rawTf);
  await loadQuickCfg();
  await syncActiveTab();
  renderTimeFeedSide();
}

init();
