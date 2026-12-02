import { getModuleSettings, saveModuleSettings } from '../../../core/storage.js';
import {
  DEFAULT_AI_SUMMARY_SETTINGS,
  MODEL_PRESETS,
} from '../../../modules/aiSummary/meta.js';

export const aiSummaryPanel = {
  id: 'aiSummary',
  title: '视频 AI 总结',
  icon: '✨',

  async render(container, { showToast }) {
    container.replaceChildren();
    const s = await getModuleSettings('aiSummary', DEFAULT_AI_SUMMARY_SETTINGS);

    const header = document.createElement('div');
    header.className = 'page-header';
    header.innerHTML = `
      <div>
        <h1>✨ 视频 AI 自动总结设置</h1>
        <p class="page-desc">配置大语言模型接口、自动触发行为与总结提示词偏好。</p>
      </div>
      <div class="header-actions">
        <button type="button" id="ai-reset-btn" class="btn btn-ghost">恢复默认设置</button>
      </div>
    `;
    container.appendChild(header);

    const card = document.createElement('form');
    card.className = 'card form-stack';
    card.innerHTML = `
      <div class="card-section-title">模型与接口配置</div>

      <div class="field">
        <label for="ai-provider">AI 接口类型</label>
        <select id="ai-provider">
          <option value="openai">OpenAI 兼容接口（DeepSeek / 通义千问 / SiliconFlow / OpenAI / Ollama）</option>
          <option value="gemini">Google Gemini API</option>
        </select>
      </div>

      <div id="ai-openai-group" class="form-stack">
        <div class="field">
          <label>一键填充常用服务商预设</label>
          <div class="preset-chips" id="ai-preset-chips"></div>
        </div>

        <div class="two-col">
          <div class="field">
            <label for="ai-baseurl">Base URL</label>
            <input id="ai-baseurl" type="text" placeholder="https://api.deepseek.com/v1" />
          </div>
          <div class="field">
            <label for="ai-model">模型名称 (Model)</label>
            <input id="ai-model" type="text" placeholder="deepseek-chat" />
          </div>
        </div>
      </div>

      <div id="ai-gemini-group" class="form-stack" hidden>
        <div class="field">
          <label for="ai-gemini-model">Gemini 模型名称</label>
          <input id="ai-gemini-model" type="text" placeholder="gemini-2.5-flash" />
        </div>
      </div>

      <div class="field">
        <label for="ai-apikey">API Key</label>
        <div class="input-row">
          <input id="ai-apikey" type="password" placeholder="sk-... 或 Gemini API Key（本地 Ollama 可留空）" />
          <button type="button" id="ai-toggle-key" class="btn btn-ghost">显示</button>
        </div>
        <span class="field-hint">密钥仅保存在你本地浏览器的扩展存储中，不会上传至任何第三方服务器。</span>
      </div>

      <div class="card-section-title" style="margin-top: 8px; margin-bottom: 0;">行为与总结偏好</div>

      <label class="check-row">
        <input id="ai-auto-summarize" type="checkbox" />
        <span>播放 B 站视频时自动提取字幕并开始流式生成总结</span>
      </label>

      <label class="check-row">
        <input id="ai-show-fab" type="checkbox" />
        <span>在 B 站视频页右下角显示「AI 总结」悬浮快捷按钮</span>
      </label>

      <div class="field">
        <label for="ai-lang">总结输出语言</label>
        <input id="ai-lang" type="text" placeholder="简体中文" />
      </div>

      <div class="field">
        <label for="ai-prompt">自定义补充指令（可选）</label>
        <textarea id="ai-prompt" rows="3" placeholder="例如：重点提取代码片段、工具名称，或使用康奈尔笔记结构输出"></textarea>
      </div>

      <div>
        <button type="submit" class="btn btn-primary">💾 保存 AI 总结设置</button>
      </div>
    `;
    container.appendChild(card);

    const providerEl = card.querySelector('#ai-provider');
    const openaiGroup = card.querySelector('#ai-openai-group');
    const geminiGroup = card.querySelector('#ai-gemini-group');
    const presetChips = card.querySelector('#ai-preset-chips');
    const baseUrlEl = card.querySelector('#ai-baseurl');
    const modelEl = card.querySelector('#ai-model');
    const geminiModelEl = card.querySelector('#ai-gemini-model');
    const apiKeyEl = card.querySelector('#ai-apikey');
    const toggleKeyBtn = card.querySelector('#ai-toggle-key');
    const autoEl = card.querySelector('#ai-auto-summarize');
    const showFabEl = card.querySelector('#ai-show-fab');
    const langEl = card.querySelector('#ai-lang');
    const promptEl = card.querySelector('#ai-prompt');

    for (const [, preset] of Object.entries(MODEL_PRESETS)) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip-btn';
      chip.textContent = preset.label;
      chip.addEventListener('click', () => {
        baseUrlEl.value = preset.baseUrl;
        modelEl.value = preset.model;
      });
      presetChips.appendChild(chip);
    }

    function syncVisibility() {
      const isGemini = providerEl.value === 'gemini';
      openaiGroup.hidden = isGemini;
      geminiGroup.hidden = !isGemini;
    }

    function fillValues(cfg) {
      providerEl.value = cfg.provider || 'openai';
      baseUrlEl.value = cfg.baseUrl || '';
      modelEl.value = cfg.model || '';
      geminiModelEl.value = cfg.geminiModel || 'gemini-2.5-flash';
      apiKeyEl.value = cfg.apiKey || '';
      autoEl.checked = cfg.autoSummarize !== false;
      showFabEl.checked = cfg.showFloatingButton !== false;
      langEl.value = cfg.summaryLanguage || '简体中文';
      promptEl.value = cfg.customPrompt || '';
      syncVisibility();
    }

    fillValues(s);

    providerEl.addEventListener('change', syncVisibility);

    toggleKeyBtn.addEventListener('click', () => {
      const isPwd = apiKeyEl.type === 'password';
      apiKeyEl.type = isPwd ? 'text' : 'password';
      toggleKeyBtn.textContent = isPwd ? '隐藏' : '显示';
    });

    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveModuleSettings(
        'aiSummary',
        {
          provider: providerEl.value,
          baseUrl: baseUrlEl.value.trim(),
          model: modelEl.value.trim(),
          geminiModel: geminiModelEl.value.trim() || 'gemini-2.5-flash',
          apiKey: apiKeyEl.value.trim(),
          autoSummarize: autoEl.checked,
          showFloatingButton: showFabEl.checked,
          summaryLanguage: langEl.value.trim() || '简体中文',
          customPrompt: promptEl.value.trim(),
        },
        { defaultSettings: DEFAULT_AI_SUMMARY_SETTINGS }
      );
      showToast('AI 视频总结设置已保存');
    });

    header.querySelector('#ai-reset-btn').addEventListener('click', async () => {
      const next = await saveModuleSettings(
        'aiSummary',
        { ...DEFAULT_AI_SUMMARY_SETTINGS, apiKey: apiKeyEl.value.trim() },
        { replace: true, defaultSettings: DEFAULT_AI_SUMMARY_SETTINGS }
      );
      fillValues(next);
      showToast('已恢复默认模型参数（保留当前 API Key）');
    });
  },
};
