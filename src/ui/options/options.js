import { mountGlobalUiZoom } from '../../core/uiScale.js';
import { MODULE_METAS } from '../../modules/registry.js';
import { aiSummaryPanel } from './panels/aiSummaryPanel.js';
import { overviewPanel } from './panels/overviewPanel.js';
import { timeFeedPanel } from './panels/timeFeedPanel.js';
import { watchLaterPanel } from './panels/watchLaterPanel.js';

/**
 * Panel Registry for the Unified Options Center.
 * Future modules with custom settings pages simply register their panel here;
 * modules without a custom panel still appear automatically in `overviewPanel`.
 */
const CUSTOM_PANELS = [
  overviewPanel,
  aiSummaryPanel,
  timeFeedPanel,
  watchLaterPanel,
];

const PANEL_MAP = new Map(CUSTOM_PANELS.map((p) => [p.id, p]));

// Automatically generate a generic info panel if a future module sets `optionsSection: true`
// before implementing its dedicated custom panel.
for (const meta of MODULE_METAS) {
  if (meta.capabilities?.optionsSection !== false && !PANEL_MAP.has(meta.id)) {
    const fallbackPanel = {
      id: meta.id,
      title: meta.shortName || meta.name,
      icon: meta.icon || '🧩',
      async render(container) {
        container.innerHTML = `
          <div class="page-header">
            <div>
              <h1>${meta.icon || '🧩'} ${meta.name}</h1>
              <p class="page-desc">${meta.description || ''}</p>
            </div>
          </div>
          <div class="card">
            <p class="page-desc">该模块暂无需额外参数配置，你可在「模块与通用设置」中随时开启或暂停。</p>
          </div>
        `;
      },
    };
    CUSTOM_PANELS.push(fallbackPanel);
    PANEL_MAP.set(meta.id, fallbackPanel);
  }
}

const sidebarNav = document.getElementById('sidebar-nav');
const panelMount = document.getElementById('panel-mount');
const toastEl = document.getElementById('toast');
const optZoomOut = document.getElementById('opt-zoom-out');
const optZoomReset = document.getElementById('opt-zoom-reset');
const optZoomIn = document.getElementById('opt-zoom-in');

let toastTimer = null;
let currentPanelId = null;

function showToast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2200);
}

function getTargetPanelIdFromHash() {
  const raw = decodeURIComponent(window.location.hash.replace(/^#/, '').trim());
  return PANEL_MAP.has(raw) ? raw : 'overview';
}

function navigateTo(panelId) {
  const target = PANEL_MAP.has(panelId) ? panelId : 'overview';
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  } else {
    renderActivePanel(target);
  }
}

function renderSidebar(activeId) {
  sidebarNav.replaceChildren();
  for (const panel of CUSTOM_PANELS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = panel.id === activeId ? 'nav-item active' : 'nav-item';
    btn.innerHTML = `<span class="nav-icon">${panel.icon}</span><span>${panel.title}</span>`;
    btn.addEventListener('click', () => navigateTo(panel.id));
    sidebarNav.appendChild(btn);
  }
}

async function renderActivePanel(panelId) {
  currentPanelId = panelId;
  renderSidebar(panelId);
  const panel = PANEL_MAP.get(panelId) || overviewPanel;
  await panel.render(panelMount, { navigateTo, showToast });
}

window.addEventListener('hashchange', () => {
  const nextId = getTargetPanelIdFromHash();
  if (nextId !== currentPanelId) {
    renderActivePanel(nextId);
  }
});

mountGlobalUiZoom({
  moduleMetas: MODULE_METAS,
  zoomOutBtn: optZoomOut,
  zoomResetBtn: optZoomReset,
  zoomInBtn: optZoomIn,
}).then(() => renderActivePanel(getTargetPanelIdFromHash()));
