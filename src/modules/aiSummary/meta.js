export const MODEL_PRESETS = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  qwen: {
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  siliconflow: {
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  ollama: {
    label: '本地 Ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
  },
};

export const DEFAULT_AI_SUMMARY_SETTINGS = {
  provider: 'openai', // 'openai' | 'gemini'
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  geminiModel: 'gemini-2.5-flash',
  autoSummarize: true,
  showFloatingButton: true,
  summaryLanguage: '简体中文',
  customPrompt: '',
};

export const aiSummaryMeta = {
  id: 'aiSummary',
  name: '视频 AI 自动总结',
  shortName: 'AI 总结',
  icon: '✨',
  description: '浏览播放 B 站视频时自动识别视频源、提取 CC/AI 字幕，在侧边栏实时流式生成带时间戳总结并支持多轮追问。',
  defaultEnabled: true,
  defaultSettings: DEFAULT_AI_SUMMARY_SETTINGS,
  capabilities: {
    popupCard: true,
    sidePanelTab: true,
    optionsSection: true,
    contentScript: true,
  },
};
