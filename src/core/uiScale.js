import {
  getCoreSettings,
  saveCoreSettings,
  subscribeStorageChanges,
} from './storage.js';

export const MIN_UI_SCALE = 80;
export const MAX_UI_SCALE = 160;
export const DEFAULT_UI_SCALE = 100;
export const UI_SCALE_STEP = 5;

export function clampUiScale(value) {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return DEFAULT_UI_SCALE;
  return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, num));
}

export function computeRootFontSizePx(scalePercent) {
  const clamped = clampUiScale(scalePercent);
  return Number(((16 * clamped) / 100).toFixed(2));
}

/**
 * Apply the global UI scale to the current HTML document root (`<html>`).
 * Because all extension UI stylesheets (`sidepanel.css`, `popup.css`, `options.css`)
 * size typography and controls in `rem` / `em`, updating root `font-size` smoothly
 * scales the entire plugin interface.
 */
export function applyUiScaleToDocument(scalePercent, doc = globalThis.document) {
  const clamped = clampUiScale(scalePercent);
  if (doc?.documentElement?.style) {
    const px = computeRootFontSizePx(clamped);
    doc.documentElement.style.fontSize = `${px}px`;
    doc.documentElement.style.setProperty('--ui-scale', String(clamped / 100));
  }
  return clamped;
}

/**
 * Mount interactive global UI zoom controls, keyboard shortcuts (`Ctrl/⌘` + `+`/`-`/`0`),
 * `Ctrl/⌘ + wheel` zoom, and cross-page storage synchronization onto any extension UI page.
 */
export async function mountGlobalUiZoom({
  moduleMetas = [],
  zoomOutBtn = null,
  zoomResetBtn = null,
  zoomInBtn = null,
  onChange = null,
} = {}) {
  let currentScale = DEFAULT_UI_SCALE;

  function syncWidgets(scale) {
    currentScale = applyUiScaleToDocument(scale);
    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${currentScale}%`;
    }
    if (zoomOutBtn) {
      zoomOutBtn.disabled = currentScale <= MIN_UI_SCALE;
    }
    if (zoomInBtn) {
      zoomInBtn.disabled = currentScale >= MAX_UI_SCALE;
    }
    onChange?.(currentScale);
  }

  async function updateScale(nextScale) {
    const clamped = clampUiScale(nextScale);
    syncWidgets(clamped);
    await saveCoreSettings({ uiScale: clamped }, moduleMetas);
  }

  const core = await getCoreSettings(moduleMetas);
  syncWidgets(core.uiScale ?? DEFAULT_UI_SCALE);

  zoomOutBtn?.addEventListener('click', () => {
    updateScale(currentScale - UI_SCALE_STEP);
  });

  zoomInBtn?.addEventListener('click', () => {
    updateScale(currentScale + UI_SCALE_STEP);
  });

  zoomResetBtn?.addEventListener('click', () => {
    updateScale(DEFAULT_UI_SCALE);
  });

  if (globalThis.document?.addEventListener) {
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        updateScale(currentScale + UI_SCALE_STEP);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        updateScale(currentScale - UI_SCALE_STEP);
      } else if (e.key === '0') {
        e.preventDefault();
        updateScale(DEFAULT_UI_SCALE);
      }
    });

    document.addEventListener(
      'wheel',
      (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? UI_SCALE_STEP : -UI_SCALE_STEP;
        updateScale(currentScale + delta);
      },
      { passive: false }
    );
  }

  subscribeStorageChanges(async ({ coreChanged }) => {
    if (!coreChanged) return;
    const latestCore = await getCoreSettings(moduleMetas);
    const latestScale = clampUiScale(latestCore.uiScale ?? DEFAULT_UI_SCALE);
    if (latestScale !== currentScale) {
      syncWidgets(latestScale);
    }
  });

  return {
    getScale: () => currentScale,
    setScale: updateScale,
  };
}
