import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterAndDeduplicateVideos,
  formatRelativePubdate,
  normalizeLiveRoomItem,
  normalizeUpArchiveItem,
  parseMidFromInput,
} from '../src/modules/timeFeed/feedService.js';
import {
  DEFAULT_FALLBACK_RULE,
  DEFAULT_RULES,
  FALLBACK_RULE_ID,
  formatRuleTimeRanges,
  getRuleDisplayLabel,
  hasRuleContentSource,
  isTimeInRange,
  matchActiveRule,
  normalizeTimeFeedSettings,
  normalizeUpUsers,
  parseMinutes,
} from '../src/modules/timeFeed/timeMatcher.js';

test('timeMatcher: parseMinutes and isTimeInRange handle normal and cross-midnight intervals', () => {
  assert.equal(parseMinutes('00:00'), 0);
  assert.equal(parseMinutes('09:30'), 570);
  assert.equal(parseMinutes('23:59'), 1439);
  assert.equal(parseMinutes('24:00'), null);
  assert.equal(parseMinutes('12:60'), null);
  assert.equal(parseMinutes('invalid'), null);

  assert.equal(isTimeInRange(parseMinutes('11:30'), '11:30', '13:30'), true);
  assert.equal(isTimeInRange(parseMinutes('12:15'), '11:30', '13:30'), true);
  assert.equal(isTimeInRange(parseMinutes('13:30'), '11:30', '13:30'), false);

  assert.equal(isTimeInRange(parseMinutes('22:30'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('23:45'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('00:15'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('01:30'), '22:30', '01:30'), false);
});

test('timeMatcher: single rule with multiple timeRanges matches both lunch and dinner slots', () => {
  const lunchDate = new Date('2026-11-15T12:10:00');
  const afternoonDate = new Date('2026-11-15T15:00:00');
  const dinnerDate = new Date('2026-11-15T18:20:00');
  const midnightDate = new Date('2026-11-15T00:45:00');

  const lunchMatch = matchActiveRule(DEFAULT_RULES, lunchDate, 'auto');
  assert.equal(lunchMatch?.id, 'meal_time');
  assert.deepEqual(lunchMatch?.matchedRange, { startTime: '11:30', endTime: '13:30' });

  const dinnerMatch = matchActiveRule(DEFAULT_RULES, dinnerDate, 'auto');
  assert.equal(dinnerMatch?.id, 'meal_time');
  assert.deepEqual(dinnerMatch?.matchedRange, { startTime: '17:30', endTime: '19:30' });

  assert.equal(
    formatRuleTimeRanges(lunchMatch),
    '11:30-13:30, 17:30-19:30'
  );

  assert.equal(matchActiveRule(DEFAULT_RULES, afternoonDate, 'auto'), null);
  assert.equal(matchActiveRule(DEFAULT_RULES, midnightDate, 'auto')?.id, 'late_night');
  assert.equal(matchActiveRule(DEFAULT_RULES, lunchDate, 'native'), null);
  assert.equal(matchActiveRule(DEFAULT_RULES, afternoonDate, 'morning_news')?.id, 'morning_news');

  const disabledMealRules = DEFAULT_RULES.map((r) =>
    r.id === 'meal_time' ? { ...r, enabled: false } : r
  );
  assert.equal(matchActiveRule(disabledMealRules, lunchDate, 'auto'), null);
  assert.equal(matchActiveRule(disabledMealRules, dinnerDate, 'auto'), null);
  assert.equal(getRuleDisplayLabel({ name: '饭点下饭', emoji: '🍚' }), '🍚 饭点下饭');
});

test('timeMatcher: supports UP-creator-only rules and legacy split meal auto-migration', () => {
  const upOnlyRule = {
    id: 'evening_subs',
    name: '晚间追更',
    emoji: '⭐',
    enabled: true,
    timeRanges: [{ startTime: '20:00', endTime: '21:30' }],
    upUsers: [{ mid: '946974', name: '影视飓风' }],
    keywords: [],
    regionIds: [],
  };

  assert.equal(hasRuleContentSource(upOnlyRule), true);
  const matched = matchActiveRule([upOnlyRule], new Date('2026-12-03T20:30:00'), 'auto');
  assert.equal(matched?.id, 'evening_subs');
  assert.equal(matched?.upUsers.length, 1);
  assert.equal(matched?.upUsers[0].mid, '946974');

  // Legacy split lunch_meal + dinner_meal untouched defaults upgrade cleanly to multi-slot meal_time
  const legacyRaw = {
    overrideRuleId: 'dinner_meal',
    rules: [
      { id: 'morning_news', startTime: '06:30', endTime: '09:30' },
      { id: 'lunch_meal', startTime: '11:30', endTime: '13:30' },
      { id: 'dinner_meal', startTime: '17:30', endTime: '19:30' },
      { id: 'late_night', startTime: '22:30', endTime: '01:30' },
    ],
  };
  const migrated = normalizeTimeFeedSettings(legacyRaw);
  assert.equal(migrated.overrideRuleId, 'meal_time');
  assert.equal(migrated.rules.find((r) => r.id === 'meal_time')?.timeRanges.length, 2);
});

test('timeMatcher: fallback default rule applies outside multi-slot rules and yields to matched slots', () => {
  const rules = [
    {
      id: 'meals',
      name: '早午晚三餐',
      enabled: true,
      timeRanges: [
        { startTime: '07:30', endTime: '08:30' },
        { startTime: '11:30', endTime: '13:00' },
        { startTime: '18:00', endTime: '19:30' },
      ],
      keywords: ['下饭'],
    },
  ];

  const fallbackEnabled = {
    enabled: true,
    name: '自习与充电',
    emoji: '📚',
    keywords: ['学习音乐'],
    upUsers: [],
    regionIds: [],
  };

  assert.equal(
    matchActiveRule(rules, new Date('2026-12-02T18:30:00'), 'auto', fallbackEnabled)?.id,
    'meals'
  );

  const gapMatch = matchActiveRule(
    rules,
    new Date('2026-12-02T15:30:00'),
    'auto',
    fallbackEnabled
  );
  assert.equal(gapMatch?.id, FALLBACK_RULE_ID);
  assert.equal(gapMatch?.isFallback, true);
});

test('feedService: parses UP mids, normalizes UP archives & live rooms, and deduplicates feeds', () => {
  assert.equal(DEFAULT_FALLBACK_RULE.enabled, true);
  assert.equal(DEFAULT_FALLBACK_RULE.includeLive, true);
  assert.deepEqual(DEFAULT_FALLBACK_RULE.keywords, ['学习音乐', '励志电影', '网络自习室']);

  assert.equal(parseMidFromInput('946974'), '946974');
  assert.equal(parseMidFromInput('UID: 946974'), '946974');
  assert.equal(parseMidFromInput('https://space.bilibili.com/946974/video?tid=0'), '946974');
  assert.equal(parseMidFromInput('影视飓风'), null);

  assert.deepEqual(
    normalizeUpUsers([{ mid: 946974, name: '影视飓风' }, { mid: '946974', name: '重复' }]),
    [{ mid: '946974', name: '影视飓风', face: '' }]
  );

  const nowMs = new Date('2026-12-03T12:00:00Z').getTime();
  assert.equal(formatRelativePubdate(Math.floor(nowMs / 1000) - 7200, nowMs), '2小时前');

  const upVideo = normalizeUpArchiveItem(
    {
      bvid: 'BV1up999',
      title: '最新一期器材评测',
      pic: '//i0.hdslb.com/up.jpg',
      pubdate: 1796200000,
      duration: 620,
      stat: { view: 52000 },
    },
    { mid: '946974', name: '影视飓风' }
  );
  assert.equal(upVideo?.isSubscribedUp, true);
  assert.equal(upVideo?.author, '影视飓风');
  assert.equal(upVideo?.duration, '10:20');

  assert.equal(
    normalizeLiveRoomItem({ roomid: 1001, live_status: 0, title: '未开播', uname: 'A' }),
    null
  );

  const liveItem = normalizeLiveRoomItem({
    roomid: 223344,
    live_status: 1,
    title: '<em class="keyword">网络自习室</em> 沉浸陪伴学习',
    uname: '学习馆长',
    user_cover: '//i0.hdslb.com/live_cover.jpg',
    online: 18600,
    cate_name: '陪伴学习',
  });

  const mixedInput = [
    upVideo,
    { bvid: 'BV1up999', title: '最新一期器材评测', author: '影视飓风' }, // duplicate of UP video via search
    liveItem,
    { id: 'live:999', roomid: '999', isLive: true, title: '整蛊直播间', author: '搞怪主播' },
    { bvid: 'BV2', title: '高分励志电影混剪', author: '影视君' },
  ];
  const result = filterAndDeduplicateVideos(mixedInput, ['恐怖', '整蛊']);
  assert.deepEqual(
    result.map((v) => v.id || v.bvid),
    ['video:BV1up999', 'live:223344', 'BV2']
  );
  // First item retains its `isSubscribedUp: true` flag!
  assert.equal(result[0].isSubscribedUp, true);
});
