import { MSG } from '../../core/constants.js';
import { notifyRuntime, notifyTab } from '../../core/messageBus.js';
import {
  getCacheEntry,
  getModuleSettings,
  isModuleEnabled,
  setCacheEntry,
} from '../../core/storage.js';
import {
  buildFollowupSystemPrompt,
  buildSummarySystemPrompt,
  buildSummaryUserContent,
  fetchSubtitleText,
  isApiConfigured,
  streamChatCompletion,
} from './llmClient.js';
import { DEFAULT_AI_SUMMARY_SETTINGS } from './meta.js';

const MAX_CACHE_ENTRIES = 40;

export function registerAiSummaryBackground(router, { moduleMetas = [] } = {}) {
  const tabStates = new Map();
  const activeControllers = new Map();

  function notifyFab(tabId, state, text) {
    notifyTab(tabId, MSG.AI_SUMMARY.FAB_STATUS, { state, text });
  }

  function broadcastTabState(tabId) {
    const state = tabStates.get(tabId);
    if (!state) return;
    notifyRuntime(MSG.AI_SUMMARY.STATE_UPDATED, { tabId, state });
  }

  async function runSummaryForTab(tabId, { forceRefresh = false } = {}) {
    const current = tabStates.get(tabId);
    if (!current || !current.videoData) return;

    const { videoData } = current;
    const videoKey = videoData.meta.key;
    const settings = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);

    if (!forceRefresh) {
      const cached = await getCacheEntry('aiSummary', videoKey);
      if (cached && cached.summary) {
        tabStates.set(tabId, {
          ...current,
          status: 'done',
          summary: cached.summary,
          hasSubtitle: cached.hasSubtitle,
          transcriptText: cached.transcriptText || '',
          error: null,
        });
        notifyFab(tabId, 'done', '已总结');
        broadcastTabState(tabId);
        return;
      }
    }

    if (!isApiConfigured(settings)) {
      tabStates.set(tabId, {
        ...current,
        status: 'needs_config',
        error: '请先在「模型设置」中配置 AI 模型与 API Key。',
      });
      notifyFab(tabId, 'ready', '需配置Key');
      broadcastTabState(tabId);
      return;
    }

    const prevController = activeControllers.get(tabId);
    if (prevController) prevController.abort();
    const controller = new AbortController();
    activeControllers.set(tabId, controller);

    tabStates.set(tabId, {
      ...current,
      status: 'loading',
      summary: '',
      error: null,
      qaHistory: [],
    });
    notifyFab(tabId, 'loading', '总结中...');
    broadcastTabState(tabId);

    try {
      let transcriptInfo = null;
      if (videoData.subtitleUrl) {
        transcriptInfo = await fetchSubtitleText(videoData.subtitleUrl);
      }

      const systemPrompt = buildSummarySystemPrompt(settings);
      const userContent = buildSummaryUserContent(videoData, transcriptInfo);

      let accumulated = '';
      const onDelta = (chunk) => {
        accumulated += chunk;
        const latest = tabStates.get(tabId);
        if (latest && latest.videoData?.meta?.key === videoKey) {
          latest.summary = accumulated;
          broadcastTabState(tabId);
        }
      };

      await streamChatCompletion({
        settings,
        systemPrompt,
        messages: [{ role: 'user', content: userContent }],
        signal: controller.signal,
        onDelta,
      });

      const hasSubtitle = Boolean(transcriptInfo && transcriptInfo.text);
      const transcriptText = transcriptInfo?.text || userContent;

      const latest = tabStates.get(tabId);
      if (latest && latest.videoData?.meta?.key === videoKey) {
        tabStates.set(tabId, {
          ...latest,
          status: 'done',
          summary: accumulated,
          hasSubtitle,
          transcriptText,
          error: null,
        });
        notifyFab(tabId, 'done', '已总结');
        broadcastTabState(tabId);
      }

      await setCacheEntry(
        'aiSummary',
        videoKey,
        {
          summary: accumulated,
          hasSubtitle,
          transcriptText,
          title: videoData.meta.title,
        },
        MAX_CACHE_ENTRIES
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      const latest = tabStates.get(tabId);
      if (latest) {
        tabStates.set(tabId, {
          ...latest,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
        notifyFab(tabId, 'error', '总结失败');
        broadcastTabState(tabId);
      }
    } finally {
      if (activeControllers.get(tabId) === controller) {
        activeControllers.delete(tabId);
      }
    }
  }

  async function runFollowupQuestion(tabId, question) {
    const current = tabStates.get(tabId);
    if (!current || !current.videoData) return;

    const settings = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);
    if (!isApiConfigured(settings)) {
      throw new Error('请先配置 API Key');
    }

    const qaHistory = [...(current.qaHistory || [])];
    qaHistory.push({ role: 'user', text: question });
    qaHistory.push({ role: 'assistant', text: '' });
    const assistantIdx = qaHistory.length - 1;

    tabStates.set(tabId, { ...current, qaHistory, qaLoading: true });
    broadcastTabState(tabId);

    const systemPrompt = buildFollowupSystemPrompt(current);
    const messages = qaHistory
      .slice(0, -1)
      .map((m) => ({ role: m.role, content: m.text }));

    try {
      let answer = '';
      const onDelta = (chunk) => {
        answer += chunk;
        const latest = tabStates.get(tabId);
        if (latest && latest.qaHistory?.[assistantIdx]) {
          latest.qaHistory[assistantIdx].text = answer;
          broadcastTabState(tabId);
        }
      };

      await streamChatCompletion({
        settings,
        systemPrompt,
        messages,
        onDelta,
      });
    } catch (err) {
      const latest = tabStates.get(tabId);
      if (latest && latest.qaHistory?.[assistantIdx]) {
        latest.qaHistory[assistantIdx].text = `❌ 回答失败：${err instanceof Error ? err.message : err}`;
      }
    } finally {
      const latest = tabStates.get(tabId);
      if (latest) {
        latest.qaLoading = false;
        broadcastTabState(tabId);
      }
    }
  }

  router.register(MSG.AI_SUMMARY.VIDEO_DETECTED, async (payload, sender) => {
    const tabId = payload.tabId || sender.tab?.id;
    if (!tabId) return { ok: false };

    const enabled = await isModuleEnabled('aiSummary', moduleMetas);
    if (!enabled) return { ok: true, skipped: true };

    const videoData = payload.videoData || payload.payload;
    if (!videoData?.meta?.key) return { ok: false };

    const prev = tabStates.get(tabId);
    const newKey = videoData.meta.key;
    const isNewVideo = !prev || prev.videoData?.meta?.key !== newKey;

    if (isNewVideo) {
      const prevCtrl = activeControllers.get(tabId);
      if (prevCtrl) prevCtrl.abort();

      tabStates.set(tabId, {
        videoData,
        status: 'idle',
        summary: '',
        hasSubtitle: Boolean(videoData.subtitleUrl),
        transcriptText: '',
        error: null,
        qaHistory: [],
        qaLoading: false,
      });

      const cached = await getCacheEntry('aiSummary', newKey);
      if (cached && cached.summary) {
        const cur = tabStates.get(tabId);
        if (cur && cur.videoData?.meta?.key === newKey) {
          tabStates.set(tabId, {
            ...cur,
            status: 'done',
            summary: cached.summary,
            hasSubtitle: cached.hasSubtitle,
            transcriptText: cached.transcriptText || '',
          });
          notifyFab(tabId, 'done', '已总结');
          broadcastTabState(tabId);
        }
        return { ok: true, cached: true };
      }

      broadcastTabState(tabId);
      const settings = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);
      if (payload.isPlaying && settings.autoSummarize !== false) {
        runSummaryForTab(tabId, { forceRefresh: false });
      }
    } else if (payload.isPlaying) {
      const settings = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);
      const cur = tabStates.get(tabId);
      if (cur && cur.status === 'idle' && settings.autoSummarize !== false) {
        runSummaryForTab(tabId, { forceRefresh: false });
      }
    }

    return { ok: true };
  });

  router.register(MSG.AI_SUMMARY.VIDEO_EXTRACT_ERROR, async (payload, sender) => {
    const tabId = payload.tabId || sender.tab?.id;
    if (!tabId) return { ok: false };

    tabStates.set(tabId, {
      videoData: null,
      status: 'error',
      summary: '',
      error: `识别视频信息失败：${payload.error}`,
      qaHistory: [],
    });
    notifyFab(tabId, 'error', '识别失败');
    broadcastTabState(tabId);
    return { ok: true };
  });

  router.register(MSG.AI_SUMMARY.GET_TAB_STATE, async (payload) => {
    const state = tabStates.get(payload.tabId) || null;
    return { ok: true, state };
  });

  router.register(MSG.AI_SUMMARY.START_SUMMARY, async (payload) => {
    runSummaryForTab(payload.tabId, { forceRefresh: Boolean(payload.forceRefresh) });
    return { ok: true };
  });

  router.register(MSG.AI_SUMMARY.ASK_FOLLOWUP, async (payload) => {
    await runFollowupQuestion(payload.tabId, payload.question);
    return { ok: true };
  });

  if (globalThis.chrome?.tabs?.onRemoved) {
    chrome.tabs.onRemoved.addListener((tabId) => {
      const ctrl = activeControllers.get(tabId);
      if (ctrl) ctrl.abort();
      activeControllers.delete(tabId);
      tabStates.delete(tabId);
    });
  }
}
