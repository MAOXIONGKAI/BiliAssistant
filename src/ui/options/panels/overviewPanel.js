import { MSG } from '../../../core/constants.js';
import { notifyRuntime } from '../../../core/messageBus.js';
import {
  clearModuleCache,
  exportAllConfig,
  getCoreSettings,
  getModuleCacheStats,
  importAllConfig,
  saveCoreSettings,
  setModuleEnabled,
  subscribeStorageChanges,
} from '../../../core/storage.js';
import {
  DEFAULT_UI_SCALE,
  MAX_UI_SCALE,
  MIN_UI_SCALE,
  UI_SCALE_STEP,
  applyUiScaleToDocument,
  clampUiScale,
} from '../../../core/uiScale.js';
import { MODULE_METAS } from '../../../modules/registry.js';

export const overviewPanel = {
  id: 'overview',
  title: '模块与通用设置',
  icon: '🧩',

  async render(container, { navigateTo, showToast }) {
    container.replaceChildren();
    let core = await getCoreSettings(MODULE_METAS);
    const cacheStats = await getModuleCacheStats('aiSummary');

    const header = document.createElement('div');
    header.className = 'page-header';
    header.innerHTML = `
      <div>
        <h1>🧩 模块管理与通用设置</h1>
        <p class="page-desc">自由启用或暂停各个功能模块，管理全局交互行为与配置备份。</p>
      </div>
    `;
    container.appendChild(header);

    // 1. Modules Card
    const modulesCard = document.createElement('section');
    modulesCard.className = 'card';
    const modTitle = document.createElement('div');
    modTitle.className = 'card-section-title';
    modTitle.textContent = '已注册功能模块';
    modulesCard.appendChild(modTitle);

    const moduleGrid = document.createElement('div');
    moduleGrid.className = 'module-grid';

    for (const meta of MODULE_METAS) {
      const enabled = core.enabledModules[meta.id] !== false;
      const row = document.createElement('div');
      row.className = enabled ? 'module-row' : 'module-row is-disabled';

      const info = document.createElement('div');
      info.className = 'module-info';

      const emoji = document.createElement('span');
      emoji.className = 'module-emoji';
      emoji.textContent = meta.icon || '🧩';

      const textCol = document.createElement('div');
      const nameEl = document.createElement('div');
      nameEl.className = 'module-name';
      nameEl.textContent = meta.name;
      const descEl = document.createElement('div');
      descEl.className = 'module-desc';
      descEl.textContent = meta.description || '';
      textCol.appendChild(nameEl);
      textCol.appendChild(descEl);

      info.appendChild(emoji);
      info.appendChild(textCol);

      const controls = document.createElement('div');
      controls.className = 'module-controls';

      if (meta.capabilities?.optionsSection !== false) {
        const cfgBtn = document.createElement('button');
        cfgBtn.type = 'button';
        cfgBtn.className = 'btn btn-ghost';
        cfgBtn.textContent = '详细配置';
        cfgBtn.addEventListener('click', () => navigateTo(meta.id));
        controls.appendChild(cfgBtn);
      }

      const switchLabel = document.createElement('label');
      switchLabel.className = 'switch';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = enabled;
      cb.addEventListener('change', async () => {
        core = await setModuleEnabled(meta.id, cb.checked, MODULE_METAS);
        row.classList.toggle('is-disabled', !cb.checked);
        showToast(cb.checked ? `已启用「${meta.name}」` : `已暂停「${meta.name}」`);
      });
      const slider = document.createElement('span');
      slider.className = 'slider';
      switchLabel.appendChild(cb);
      switchLabel.appendChild(slider);
      controls.appendChild(switchLabel);

      row.appendChild(info);
      row.appendChild(controls);
      moduleGrid.appendChild(row);
    }

    modulesCard.appendChild(moduleGrid);
    container.appendChild(modulesCard);

    // 2. Global Preferences Card
    const prefCard = document.createElement('section');
    prefCard.className = 'card';
    prefCard.innerHTML = `
      <div class="card-section-title">全局界面与交互偏好</div>
      <div class="form-stack">
        <div class="field">
          <label for="opt-ui-scale">全局插件界面字号与缩放（${MIN_UI_SCALE}% - ${MAX_UI_SCALE}%）</label>
          <div class="scale-slider-row">
            <input
              id="opt-ui-scale"
              type="range"
              min="${MIN_UI_SCALE}"
              max="${MAX_UI_SCALE}"
              step="${UI_SCALE_STEP}"
            />
            <span id="opt-ui-scale-text" class="scale-badge">100%</span>
            <button type="button" id="opt-ui-scale-reset" class="btn btn-ghost">恢复 100%</button>
          </div>
          <span class="field-hint">调整后侧边栏、快捷弹窗与设置中心的所有按钮、标题、正文均会等比放大或缩小（也支持在任意插件界面按 Ctrl/⌘ + 加减号或滚轮快速缩放）。</span>
        </div>

        <div class="field">
          <label for="opt-action-behavior">点击浏览器工具栏扩展图标时</label>
          <select id="opt-action-behavior">
            <option value="popup">打开快捷控制弹窗（推荐：快速切换模块、切换时段首页或打开侧边栏）</option>
            <option value="sidepanel">直接打开侧边栏工作台（适合高频使用视频 AI 总结）</option>
          </select>
          <span class="field-hint">无论选择哪种方式，B 站视频页右下角的悬浮按钮始终可直接唤起侧边栏。</span>
        </div>
      </div>
    `;
    container.appendChild(prefCard);

    const scaleRange = prefCard.querySelector('#opt-ui-scale');
    const scaleText = prefCard.querySelector('#opt-ui-scale-text');
    const scaleResetBtn = prefCard.querySelector('#opt-ui-scale-reset');

    const initScale = clampUiScale(core.uiScale ?? DEFAULT_UI_SCALE);
    scaleRange.value = String(initScale);
    scaleText.textContent = `${initScale}%`;

    scaleRange.addEventListener('input', async () => {
      const next = clampUiScale(scaleRange.value);
      scaleText.textContent = `${next}%`;
      applyUiScaleToDocument(next);
      core = await saveCoreSettings({ uiScale: next }, MODULE_METAS);
    });

    scaleResetBtn.addEventListener('click', async () => {
      scaleRange.value = String(DEFAULT_UI_SCALE);
      scaleText.textContent = `${DEFAULT_UI_SCALE}%`;
      applyUiScaleToDocument(DEFAULT_UI_SCALE);
      core = await saveCoreSettings({ uiScale: DEFAULT_UI_SCALE }, MODULE_METAS);
      showToast('全局字号已恢复 100%');
    });

    subscribeStorageChanges(async ({ coreChanged }) => {
      if (!coreChanged || !container.contains(scaleRange)) return;
      const latest = await getCoreSettings(MODULE_METAS);
      const val = clampUiScale(latest.uiScale ?? DEFAULT_UI_SCALE);
      scaleRange.value = String(val);
      scaleText.textContent = `${val}%`;
    });

    const behaviorSelect = prefCard.querySelector('#opt-action-behavior');
    behaviorSelect.value = core.actionBehavior || 'popup';
    behaviorSelect.addEventListener('change', async () => {
      core = await saveCoreSettings({ actionBehavior: behaviorSelect.value }, MODULE_METAS);
      notifyRuntime(MSG.CORE.SYNC_ACTION_BEHAVIOR);
      showToast('工具栏图标点击行为已更新');
    });

    // 3. Maintenance & Backup Card
    const dataCard = document.createElement('section');
    dataCard.className = 'card';
    dataCard.innerHTML = `
      <div class="card-section-title">缓存与配置备份</div>
      <div class="form-stack">
        <div class="field">
          <label>AI 视频总结缓存</label>
          <span class="field-hint" id="cache-count-text">当前已缓存 ${cacheStats.count} 条视频总结记录（最多保留最近 40 条）。</span>
          <div style="margin-top: 6px;">
            <button type="button" id="btn-clear-cache" class="btn btn-ghost">🗑️ 清空 AI 总结缓存</button>
          </div>
        </div>
        <div class="field">
          <label>导出 / 导入配置备份</label>
          <span class="field-hint">支持将所有模块开关、时段规则与模型配置导出为 JSON 文件备份或迁移。</span>
          <div style="display:flex; gap:10px; margin-top: 6px; flex-wrap: wrap;">
            <button type="button" id="btn-export-cfg" class="btn btn-ghost">📤 导出配置 JSON</button>
            <button type="button" id="btn-import-cfg" class="btn btn-ghost">📥 导入配置 JSON</button>
            <input type="file" id="file-import-cfg" accept="application/json" hidden />
          </div>
        </div>
      </div>
    `;
    container.appendChild(dataCard);

    dataCard.querySelector('#btn-clear-cache').addEventListener('click', async () => {
      await clearModuleCache('aiSummary');
      dataCard.querySelector('#cache-count-text').textContent =
        '当前已缓存 0 条视频总结记录（最多保留最近 40 条）。';
      showToast('已清空 AI 总结缓存');
    });

    dataCard.querySelector('#btn-export-cfg').addEventListener('click', async () => {
      const data = await exportAllConfig(MODULE_METAS);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bili-assistant-config-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('配置文件已导出');
    });

    const fileInput = dataCard.querySelector('#file-import-cfg');
    dataCard.querySelector('#btn-import-cfg').addEventListener('click', () => {
      fileInput.click();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        await importAllConfig(parsed, MODULE_METAS);
        notifyRuntime(MSG.CORE.SYNC_ACTION_BEHAVIOR);
        showToast('配置导入成功！');
        await overviewPanel.render(container, { navigateTo, showToast });
      } catch (err) {
        showToast(`导入失败：${err instanceof Error ? err.message : 'JSON 格式错误'}`);
      } finally {
        fileInput.value = '';
      }
    });
  },
};
