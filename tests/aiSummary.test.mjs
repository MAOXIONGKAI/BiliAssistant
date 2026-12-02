import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compactTranscript,
  isApiConfigured,
} from '../src/modules/aiSummary/llmClient.js';
import {
  isSupportedVideoUrl,
  parseVideoIdentifier,
  pickBestSubtitle,
} from '../src/modules/aiSummary/videoExtractor.js';
import { MODULE_METAS, getModuleMeta } from '../src/modules/registry.js';

test('videoExtractor: identifies supported Bilibili video URLs and parses identifiers', () => {
  assert.equal(isSupportedVideoUrl('https://www.bilibili.com/video/BV1xx411c7mD/?p=2'), true);
  assert.equal(isSupportedVideoUrl('https://www.bilibili.com/bangumi/play/ep123456'), true);
  assert.equal(isSupportedVideoUrl('https://www.bilibili.com/list/watchlater?bvid=BV1xx411c7mD'), true);
  assert.equal(isSupportedVideoUrl('https://www.bilibili.com/'), false);
  assert.equal(isSupportedVideoUrl('https://example.com/video/BV1xx411c7mD'), false);

  assert.deepEqual(
    parseVideoIdentifier('https://www.bilibili.com/video/BV1xx411c7mD?p=3'),
    { type: 'archive', bvid: 'BV1xx411c7mD', p: 3, key: 'BV1xx411c7mD:p3' }
  );
  assert.deepEqual(
    parseVideoIdentifier('https://www.bilibili.com/video/av170001/'),
    { type: 'archive', aid: '170001', p: 1, key: 'av170001:p1' }
  );
  assert.deepEqual(
    parseVideoIdentifier('https://www.bilibili.com/list/watchlater?bvid=BV1ab411c7mZ&p=2'),
    { type: 'archive', bvid: 'BV1ab411c7mZ', p: 2, key: 'BV1ab411c7mZ:p2' }
  );
  assert.deepEqual(
    parseVideoIdentifier('https://www.bilibili.com/bangumi/play/ep7890'),
    { type: 'bangumi', epId: '7890', key: 'ep7890' }
  );
  assert.deepEqual(
    parseVideoIdentifier('https://www.bilibili.com/bangumi/play/ss4567'),
    { type: 'bangumi', seasonId: '4567', key: 'ss4567' }
  );
});

test('videoExtractor: pickBestSubtitle prioritizes Chinese CC/AI subtitles', () => {
  const subs = [
    { lan: 'en', subtitle_url: '//s/en.json' },
    { lan: 'ai-zh', subtitle_url: '//s/ai-zh.json' },
    { lan: 'zh-CN', subtitle_url: '//s/zh-CN.json' },
  ];
  assert.equal(pickBestSubtitle(subs)?.lan, 'zh-CN');
  assert.equal(pickBestSubtitle(subs.slice(0, 2))?.lan, 'ai-zh');
  assert.equal(pickBestSubtitle([]), null);
});

test('llmClient: compactTranscript samples long transcripts and checks API configuration', () => {
  const shortRes = compactTranscript(['[00:01] 你好', '[00:05] 世界'], 200);
  assert.equal(shortRes.truncated, false);

  const manyLines = Array.from({ length: 100 }, (_, i) => `[00:${String(i).padStart(2, '0')}] 这是一段用于测试均匀采样的字幕文本内容`);
  const longRes = compactTranscript(manyLines, 300);
  assert.equal(longRes.truncated, true);
  assert.ok(longRes.text.length <= 300);

  assert.equal(isApiConfigured({ provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: '' }), false);
  assert.equal(isApiConfigured({ provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-123' }), true);
  assert.equal(isApiConfigured({ provider: 'openai', baseUrl: 'http://localhost:11434/v1', apiKey: '' }), true);
  assert.equal(isApiConfigured({ provider: 'gemini', apiKey: '' }), false);
  assert.equal(isApiConfigured({ provider: 'gemini', apiKey: 'AIza-xxx' }), true);
});

test('registry: all registered modules expose valid metadata contracts', () => {
  assert.ok(MODULE_METAS.length >= 2);
  const seenIds = new Set();
  for (const meta of MODULE_METAS) {
    assert.ok(typeof meta.id === 'string' && meta.id.length > 0);
    assert.ok(!seenIds.has(meta.id), `Duplicate module id: ${meta.id}`);
    seenIds.add(meta.id);
    assert.ok(typeof meta.name === 'string' && meta.name.length > 0);
    assert.ok(typeof meta.defaultSettings === 'object');
    assert.equal(getModuleMeta(meta.id), meta);
  }
});
