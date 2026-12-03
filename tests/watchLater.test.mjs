import assert from 'node:assert/strict';
import test from 'node:test';

import { MSG } from '../src/core/constants.js';
import { createMessageRouter } from '../src/core/messageBus.js';
import { __resetMemoryStoreForTests } from '../src/core/storage.js';
import { MODULE_METAS } from '../src/modules/registry.js';
import { registerWatchLaterBackground } from '../src/modules/watchLaterReminder/background.js';
import {
  MAX_REMINDER_ITEMS_CAP,
  normalizeWatchLaterSettings,
} from '../src/modules/watchLaterReminder/meta.js';
import {
  extractCsrfFromCookie,
  formatAddedDaysAgo,
  selectOverdueWatchLaterItems,
} from '../src/modules/watchLaterReminder/watchLaterService.js';

test('watchLater meta & cookie helpers: enforces max 5 cap and extracts bili_jct CSRF', () => {
  const cfg = normalizeWatchLaterSettings({ staleDays: 14, maxItemsPerVisit: 99, snoozeHours: 48 });
  assert.equal(cfg.staleDays, 14);
  assert.equal(cfg.maxItemsPerVisit, MAX_REMINDER_ITEMS_CAP);
  assert.equal(cfg.maxItemsPerVisit, 5);
  assert.equal(cfg.snoozeHours, 48);

  assert.equal(
    extractCsrfFromCookie('buvid3=abc; SESSDATA=xyz; bili_jct=csrf_token_12345; DedeUserID=99'),
    'csrf_token_12345'
  );
  assert.equal(extractCsrfFromCookie('buvid3=abc'), '');
});

test('selectOverdueWatchLaterItems: filters by staleDays, skips snoozed, sorts oldest-first, and caps at 5 even on large lists', () => {
  const nowMs = new Date('2026-12-03T16:00:00Z').getTime();
  const nowSec = Math.floor(nowMs / 1000);
  const day = 86400;

  // Build 40 WatchLater videos: 30 overdue (>= 7 days), 10 recent (< 7 days)
  const hugeList = [];
  for (let i = 1; i <= 30; i += 1) {
    hugeList.push({
      aid: 1000 + i,
      bvid: `BV1old${String(i).padStart(2, '0')}`,
      title: `积压视频 #${i}`,
      owner: { name: 'UP主' },
      duration: 300,
      add_at: nowSec - (7 + i) * day, // 8 days ago .. 37 days ago
      viewed: i === 30, // oldest #30 was already viewed
    });
  }
  for (let j = 1; j <= 10; j += 1) {
    hugeList.push({
      aid: 2000 + j,
      bvid: `BV1new${j}`,
      title: `刚收藏视频 #${j}`,
      owner: { name: 'UP主' },
      duration: 180,
      add_at: nowSec - 2 * day, // only 2 days old
      viewed: false,
    });
  }

  // Snooze the 2nd oldest item (`BV1old29`), and include an expired snooze on `BV1old28`
  const snoozeMap = {
    BV1old29: nowMs + 12 * 3600 * 1000,
    BV1old28: nowMs - 1000,
  };

  const res = selectOverdueWatchLaterItems(hugeList, {
    staleDays: 7,
    maxItems: 20, // Even if caller passes >5, hard cap MUST limit to 5!
    snoozeMap,
    skipViewed: true, // Skips BV1old30
    nowMs,
  });

  assert.equal(res.totalWatchLaterCount, 40);
  // 30 overdue - 1 viewed (BV1old30) - 1 active snooze (BV1old29) = 28 eligible overdue items
  assert.equal(res.totalOverdueCount, 28);
  assert.equal(res.selectedItems.length, 5);
  // Oldest remaining eligible items first: #28 (35 days ago), #27, #26, #25, #24
  assert.deepEqual(
    res.selectedItems.map((v) => v.bvid),
    ['BV1old28', 'BV1old27', 'BV1old26', 'BV1old25', 'BV1old24']
  );
  assert.equal(formatAddedDaysAgo(nowSec - 15 * day, nowMs), '15 天前放入');
});

test('watchLater background: coordinates once-per-visit claim, release on unauthenticated, commit, and snoozing', async () => {
  __resetMemoryStoreForTests();
  const router = createMessageRouter();
  registerWatchLaterBackground(router, { moduleMetas: MODULE_METAS });

  const dispatch = (type, payload = {}, sender = { tab: { id: 1 } }) =>
    new Promise((resolve) => {
      router.handleIncoming({ type, payload }, sender, resolve);
    });

  // 1. Tab 1 acquires visit prompt
  const claim1 = await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'acquire' }, { tab: { id: 1 } });
  assert.equal(claim1.allowed, true);

  // 2. Concurrent Tab 2 opened simultaneously is blocked by Tab 1's active lease
  const claim2 = await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'acquire' }, { tab: { id: 2 } });
  assert.equal(claim2.allowed, false);

  // 3. Suppose user wasn't logged in yet on Tab 1 -> Tab 1 releases claim so post-login navigation can retry
  await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'release' }, { tab: { id: 1 } });
  const claimRetry = await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'acquire' }, { tab: { id: 2 } });
  assert.equal(claimRetry.allowed, true);

  // 4. Commit marks visit completed -> subsequent Bilibili navigations in this session don't nag again
  await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'commit' }, { tab: { id: 2 } });
  const afterCommit = await dispatch(MSG.WATCH_LATER.CLAIM_VISIT_PROMPT, { stage: 'acquire' }, { tab: { id: 3 } });
  assert.equal(afterCommit.allowed, false);

  // 5. Snoozing and clearing snoozes
  await dispatch(MSG.WATCH_LATER.SNOOZE_VIDEO, { key: 'BV1test', snoozeHours: 24 });
  const snoozeRes = await dispatch(MSG.WATCH_LATER.GET_SNOOZE_MAP);
  assert.equal(snoozeRes.count, 1);
  assert.ok(snoozeRes.snoozeMap.BV1test > Date.now());

  await dispatch(MSG.WATCH_LATER.CLEAR_SNOOZES);
  const clearedRes = await dispatch(MSG.WATCH_LATER.GET_SNOOZE_MAP);
  assert.equal(clearedRes.count, 0);
});
