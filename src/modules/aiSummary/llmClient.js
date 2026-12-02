import { formatDuration } from '../../core/biliApi.js';

export const MAX_TRANSCRIPT_CHARS = 28000;

export function compactTranscript(lines, maxChars = MAX_TRANSCRIPT_CHARS) {
  const full = lines.join('\n');
  if (full.length <= maxChars) return { text: full, truncated: false };

  const ratio = maxChars / full.length;
  const step = Math.max(2, Math.ceil(1 / ratio));
  const sampled = [];
  for (let i = 0; i < lines.length; i += step) {
    sampled.push(lines[i]);
  }
  return {
    text: sampled.join('\n').slice(0, maxChars),
    truncated: true,
  };
}

export async function fetchSubtitleText(subtitleUrl) {
  if (!subtitleUrl) return null;
  const res = await fetch(subtitleUrl);
  if (!res.ok) throw new Error(`字幕下载失败 (HTTP ${res.status})`);
  const json = await res.json();
  const body = Array.isArray(json?.body) ? json.body : [];
  if (body.length === 0) return null;

  const lines = body
    .filter((item) => item && item.content)
    .map((item) => `[${formatDuration(item.from)}] ${String(item.content).trim()}`);

  return compactTranscript(lines);
}

export function isApiConfigured(settings) {
  if (!settings) return false;
  if (settings.apiKey && settings.apiKey.trim()) return true;
  if (
    settings.provider === 'openai' &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(settings.baseUrl || '')
  ) {
    return true; // Local Ollama / LM Studio doesn't require an API key
  }
  return false;
}

export function buildSummarySystemPrompt(settings) {
  const lang = settings.summaryLanguage || '简体中文';
  const base = `你是一个专业的 Bilibili 视频内容分析助手。请使用${lang}输出结构清晰、信息密度高的视频总结。
要求：
1. 先用 2~3 句话概括视频的核心主题与结论（**核心摘要**）。
2. 如果提供了带时间戳的字幕，请按内容逻辑梳理 **分段大纲**，每段附上对应的可点击时间戳（严格使用 [MM:SS] 或 [HH:MM:SS] 格式，例如 [02:15]）。
3. 提炼 3~6 条 **关键要点 / 干货**。
4. 如果没有字幕（仅基于标题、简介、标签和热门评论），请在开头明确提示「⚠️ 该视频暂无 CC/AI 字幕，以下基于视频元信息与评论区辅助总结」，不要编造未出现的具体细节。`;

  if (settings.customPrompt && settings.customPrompt.trim()) {
    return `${base}\n\n用户额外要求：\n${settings.customPrompt.trim()}`;
  }
  return base;
}

export function buildSummaryUserContent(videoData, transcriptInfo) {
  const { meta, subtitleLang, tags, hotComments } = videoData;
  const durationStr = meta.duration ? formatDuration(meta.duration) : '未知';
  const parts = [
    `视频标题：${meta.title}${meta.partTitle ? `（分P：${meta.partTitle}）` : ''}`,
    `UP主：${meta.author} | 时长：${durationStr} | BV号：${meta.bvid || '无'}`,
  ];

  if (meta.desc) {
    parts.push(`视频简介：\n${meta.desc.slice(0, 800)}`);
  }

  if (transcriptInfo && transcriptInfo.text) {
    parts.push(
      `字幕来源：${subtitleLang || 'CC/AI字幕'}${transcriptInfo.truncated ? '（已按时间均匀采样）' : ''}\n字幕内容：\n${transcriptInfo.text}`
    );
  } else {
    if (Array.isArray(tags) && tags.length > 0) {
      parts.push(`视频标签：${tags.join('、')}`);
    }
    if (Array.isArray(hotComments) && hotComments.length > 0) {
      parts.push(`热门评论：\n${hotComments.map((c, i) => `${i + 1}. ${c}`).join('\n')}`);
    }
    parts.push('（注意：此视频未获取到 CC 或 AI 字幕。）');
  }

  return parts.join('\n\n');
}

export function buildFollowupSystemPrompt(state) {
  const contextText = (state.transcriptText || state.videoData?.meta?.title || '').slice(0, 20000);
  return `你正在回答用户关于以下 Bilibili 视频的追问。请结合视频字幕/元信息和之前的总结，给出准确、简洁的回答。如果涉及时间点，请使用 [MM:SS] 格式。\n\n视频信息与字幕：\n${contextText}\n\n已生成的总结：\n${state.summary || ''}`;
}

async function streamOpenAICompatible({ settings, systemPrompt, messages, signal, onDelta }) {
  const baseUrl = (settings.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: settings.model || 'deepseek-chat',
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages,
      ],
      stream: true,
      temperature: 0.3,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`API 请求失败 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const json = JSON.parse(dataStr);
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) onDelta(delta);
      } catch {
        // Ignore partial JSON frames
      }
    }
  }
}

async function streamGemini({ settings, systemPrompt, messages, signal, onDelta }) {
  const model = settings.geminiModel || 'gemini-2.5-flash';
  const apiKey = settings.apiKey;
  if (!apiKey) throw new Error('请先在设置中填写 Gemini API Key');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.3 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API 请求失败 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr) continue;
      try {
        const json = JSON.parse(dataStr);
        const parts = json.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p.text) onDelta(p.text);
        }
      } catch {
        // Ignore partial JSON frames
      }
    }
  }
}

/**
 * Unified streaming chat completion entry point across OpenAI-compatible and Gemini providers.
 * @param {object} params
 * @param {object} params.settings
 * @param {string} params.systemPrompt
 * @param {Array<{role: 'user'|'assistant', content: string}>} params.messages
 * @param {AbortSignal} [params.signal]
 * @param {(delta: string) => void} params.onDelta
 */
export async function streamChatCompletion({ settings, systemPrompt, messages, signal, onDelta }) {
  if (settings.provider === 'gemini') {
    return streamGemini({ settings, systemPrompt, messages, signal, onDelta });
  }
  return streamOpenAICompatible({ settings, systemPrompt, messages, signal, onDelta });
}
