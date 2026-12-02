import assert from 'node:assert/strict';
import test from 'node:test';

import {
  __resetMemoryStoreForTests,
  getCoreSettings,
  saveCoreSettings,
} from '../src/core/storage.js';
import {
  DEFAULT_UI_SCALE,
  MAX_UI_SCALE,
  MIN_UI_SCALE,
  applyUiScaleToDocument,
  clampUiScale,
  computeRootFontSizePx,
} from '../src/core/uiScale.js';
import { MODULE_METAS } from '../src/modules/registry.js';

test('uiScale: clamps scale percentage into supported range', () => {
  assert.equal(clampUiScale(120), 120);
  assert.equal(clampUiScale(10), MIN_UI_SCALE);
  assert.equal(clampUiScale(999), MAX_UI_SCALE);
  assert.equal(clampUiScale('abc'), DEFAULT_UI_SCALE);
  assert.equal(clampUiScale(112.6), 113);
});

test('uiScale: computes root font size and applies it to the document root', () => {
  assert.equal(computeRootFontSizePx(100), 16);
  assert.equal(computeRootFontSizePx(125), 20);
  assert.equal(computeRootFontSizePx(150), 24);

  const props = {};
  const fakeDoc = {
    documentElement: {
      style: {
        fontSize: '',
        setProperty(k, v) {
          props[k] = v;
        },
      },
    },
  };

  const applied = applyUiScaleToDocument(140, fakeDoc);
  assert.equal(applied, 140);
  assert.equal(fakeDoc.documentElement.style.fontSize, '22.4px');
  assert.equal(props['--ui-scale'], '1.4');

  // Out-of-range values are clamped before applying
  applyUiScaleToDocument(500, fakeDoc);
  assert.equal(fakeDoc.documentElement.style.fontSize, `${computeRootFontSizePx(MAX_UI_SCALE)}px`);
});

test('uiScale: global scale persists in core settings with default 100%', async () => {
  __resetMemoryStoreForTests();
  const initial = await getCoreSettings(MODULE_METAS);
  assert.equal(initial.uiScale, DEFAULT_UI_SCALE);

  await saveCoreSettings({ uiScale: 130 }, MODULE_METAS);
  const updated = await getCoreSettings(MODULE_METAS);
  assert.equal(updated.uiScale, 130);
  // Saving uiScale must not wipe module toggles
  assert.equal(updated.enabledModules.aiSummary, true);
  assert.equal(updated.enabledModules.timeFeed, true);
});
