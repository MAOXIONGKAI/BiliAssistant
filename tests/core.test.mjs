import assert from 'node:assert/strict';
import test from 'node:test';

import {
  encWbi,
  formatDuration,
  formatPlayCount,
  getMixinKey,
  md5,
  normalizePicUrl,
  stripHtmlTags,
} from '../src/core/biliApi.js';
import {
  escapeHtml,
  parseTimestampToSeconds,
  renderMarkdown,
} from '../src/core/markdown.js';
import { createMessageRouter } from '../src/core/messageBus.js';
import { SIDEPANEL_PORT_NAME } from '../src/core/constants.js';
import { createSidePanelController } from '../src/core/sidePanelController.js';
import {
  __resetMemoryStoreForTests,
  exportAllConfig,
  getCacheEntry,
  getCoreSettings,
  getModuleCacheStats,
  getModuleSettings,
  importAllConfig,
  isModuleEnabled,
  saveModuleSettings,
  setCacheEntry,
  setModuleEnabled,
  subscribeStorageChanges,
} from '../src/core/storage.js';
import { MODULE_METAS } from '../src/modules/registry.js';

test('biliApi: md5, getMixinKey, and encWbi produce deterministic WBI signatures', () => {
  assert.equal(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5('abc'), '900150983cd24fb0d6963f7d28e17f72');

  const imgKey = '7cd084941338484aae1ad9425b84077c';
  const subKey = '4932caff0ff746eab6f01bf08b70ac45';
  assert.equal(getMixinKey(imgKey + subKey), 'ea1db124af3c7062474693fa704f4ff8');

  const query = encWbi({ foo: '114', bar: '514', baz: 1919810 }, imgKey, subKey, 1702204169);
  assert.ok(query.includes('wts=1702204169'));
  assert.ok(query.includes('w_rid='));
});

test('biliApi: formatting and HTML sanitization helpers work properly', () => {
  assert.equal(stripHtmlTags('<em class="keyword">下饭</em>视频合集'), '下饭视频合集');
  assert.equal(normalizePicUrl('//i0.hdslb.com/a.jpg'), 'https://i0.hdslb.com/a.jpg');
  assert.equal(normalizePicUrl('http://i0.hdslb.com/a.jpg'), 'https://i0.hdslb.com/a.jpg');
  assert.equal(formatDuration(125), '02:05');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration('10:24'), '10:24');
  assert.equal(formatPlayCount(850), '850');
  assert.equal(formatPlayCount(15400), '1.5万');
  assert.equal(formatPlayCount(230000000), '2.3亿');
});

test('markdown: escapes XSS and converts [MM:SS] / [HH:MM:SS] into clickable buttons', () => {
  assert.equal(parseTimestampToSeconds('02:15'), 135);
  assert.equal(parseTimestampToSeconds('1:02:05'), 3725);
  assert.equal(parseTimestampToSeconds('invalid'), null);
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');

  const html = renderMarkdown('## 核心摘要\n- 重点结论在 [02:15] 处 **非常重要**\n- 恶意标签 <img src=x onerror=alert(1)>');
  assert.ok(html.includes('<h3>核心摘要</h3>'));
  assert.ok(html.includes('class="ts-chip" data-seconds="135"'));
  assert.ok(html.includes('<strong>非常重要</strong>'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img'));
});

test('storage: manages core toggles, module settings, LRU cache, and config import/export', async () => {
  __resetMemoryStoreForTests();

  const events = [];
  const unsub = subscribeStorageChanges((evt) => events.push(evt));

  const initialCore = await getCoreSettings(MODULE_METAS);
  assert.equal(initialCore.enabledModules.aiSummary, true);
  assert.equal(initialCore.enabledModules.timeFeed, true);

  await setModuleEnabled('timeFeed', false, MODULE_METAS);
  assert.equal(await isModuleEnabled('timeFeed', MODULE_METAS), false);
  assert.equal(await isModuleEnabled('aiSummary', MODULE_METAS), true);

  await saveModuleSettings('aiSummary', { model: 'qwen-max' }, { defaultSettings: { model: 'deepseek-chat', provider: 'openai' } });
  const aiCfg = await getModuleSettings('aiSummary', { model: 'deepseek-chat', provider: 'openai' });
  assert.equal(aiCfg.model, 'qwen-max');
  assert.equal(aiCfg.provider, 'openai');

  // Test LRU eviction (maxEntries = 2)
  await setCacheEntry('aiSummary', 'v1', { summary: 'S1' }, 2);
  await new Promise((r) => setTimeout(r, 5));
  await setCacheEntry('aiSummary', 'v2', { summary: 'S2' }, 2);
  await new Promise((r) => setTimeout(r, 5));
  await setCacheEntry('aiSummary', 'v3', { summary: 'S3' }, 2);

  assert.equal((await getModuleCacheStats('aiSummary')).count, 2);
  assert.equal(await getCacheEntry('aiSummary', 'v1'), null);
  assert.equal((await getCacheEntry('aiSummary', 'v3'))?.summary, 'S3');

  // Test Export & Import
  const exported = await exportAllConfig(MODULE_METAS);
  assert.equal(exported.core.enabledModules.timeFeed, false);
  assert.equal(exported.modules.aiSummary.model, 'qwen-max');

  __resetMemoryStoreForTests();
  await importAllConfig(exported, MODULE_METAS);
  assert.equal(await isModuleEnabled('timeFeed', MODULE_METAS), false);
  assert.equal((await getModuleSettings('aiSummary', {})).model, 'qwen-max');

  assert.ok(events.length >= 2);
  unsub();
});

test('messageBus: invokes handlers synchronously on current tick and catches async/sync errors', async () => {
  const router = createMessageRouter();

  let invokedSynchronously = false;
  router.register('demo:gesture', () => {
    invokedSynchronously = true;
    return Promise.resolve({ opened: true });
  });
  router.register('demo:ping', async (payload) => ({ pong: payload.value * 2 }));
  router.register('demo:fail', async () => {
    throw new Error('模拟异常');
  });

  assert.throws(() => router.register('demo:ping', () => {}), /Duplicate message handler/);

  // Verify synchronous invocation in the exact same call stack tick (required for chrome.sidePanel.open)
  const gesturePromise = new Promise((resolve) => {
    router.handleIncoming({ type: 'demo:gesture' }, {}, resolve);
    assert.equal(invokedSynchronously, true);
  });
  assert.deepEqual(await gesturePromise, { ok: true, opened: true });

  const okRes = await new Promise((resolve) => {
    const handled = router.handleIncoming({ type: 'demo:ping', payload: { value: 21 } }, {}, resolve);
    assert.equal(handled, true);
  });
  assert.deepEqual(okRes, { ok: true, pong: 42 });

  const errRes = await new Promise((resolve) => {
    router.handleIncoming({ type: 'demo:fail' }, {}, resolve);
  });
  assert.deepEqual(errRes, { ok: false, error: '模拟异常' });

  assert.equal(router.handleIncoming({ type: 'unknown:msg' }, {}, () => {}), false);
});

test('sidePanelController: toggles open/close synchronously per window and resets on native X close', async () => {
  const openCalls = [];
  const stateEvents = [];
  const ctrl = createSidePanelController({
    sidePanelApi: {
      open(opts) {
        openCalls.push(opts);
        return Promise.resolve();
      },
    },
    onWindowStateChange(windowId, open) {
      stateEvents.push({ windowId, open });
    },
  });

  function makeFakePort(name = SIDEPANEL_PORT_NAME) {
    const msgListeners = [];
    const discListeners = [];
    const posted = [];
    return {
      name,
      posted,
      onMessage: { addListener: (fn) => msgListeners.push(fn) },
      onDisconnect: { addListener: (fn) => discListeners.push(fn) },
      postMessage: (m) => posted.push(m),
      emitMessage: (m) => msgListeners.forEach((fn) => fn(m)),
      emitDisconnect: () => discListeners.forEach((fn) => fn()),
    };
  }

  // 1. Initially closed in Window 1 -> toggleSync opens synchronously on the same tick
  const senderWin1 = { tab: { id: 101, windowId: 1 } };
  const openPromise = ctrl.toggleSync({}, senderWin1);
  assert.equal(openCalls.length, 1); // Called synchronously before awaiting!
  assert.deepEqual(openCalls[0], { tabId: 101 });
  assert.deepEqual(await openPromise, { ok: true, action: 'opened' });

  // 2. SidePanel connects and registers Window 1
  const portWin1 = makeFakePort();
  ctrl.handlePortConnect(portWin1);
  portWin1.emitMessage({ type: 'REGISTER_WINDOW', windowId: 1 });
  assert.equal(ctrl.isOpenInWindow(1), true);
  assert.equal(ctrl.isOpenInWindow(2), false);

  // 3. Window 2 is still closed -> clicking FAB in Window 2 opens Window 2 without closing Window 1
  await ctrl.toggleSync({}, { tab: { id: 202, windowId: 2 } });
  assert.equal(openCalls.length, 2);
  assert.equal(ctrl.isOpenInWindow(1), true);

  // 4. Clicking FAB again in Window 1 sends CLOSE_SIDE_PANEL and marks Window 1 closed
  const closeRes = ctrl.toggleSync({}, senderWin1);
  assert.deepEqual(closeRes, { ok: true, action: 'closed' });
  assert.deepEqual(portWin1.posted, [{ type: 'CLOSE_SIDE_PANEL' }]);
  assert.equal(ctrl.isOpenInWindow(1), false);

  // 5. If opened again and user clicks Chrome's native X button (port disconnects), state resets automatically
  const portWin1Reopen = makeFakePort();
  ctrl.handlePortConnect(portWin1Reopen);
  portWin1Reopen.emitMessage({ type: 'REGISTER_WINDOW', windowId: 1 });
  assert.equal(ctrl.isOpenInWindow(1), true);
  portWin1Reopen.emitDisconnect();
  assert.equal(ctrl.isOpenInWindow(1), false);
  assert.ok(stateEvents.some((e) => e.windowId === 1 && e.open === false));
});
