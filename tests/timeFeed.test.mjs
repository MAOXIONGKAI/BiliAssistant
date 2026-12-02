import assert from 'node:assert/strict';
import test from 'node:test';

import {
  filterAndDeduplicateVideos,
  normalizeLiveRoomItem,
} from '../src/modules/timeFeed/feedService.js';
import {
  DEFAULT_FALLBACK_RULE,
  DEFAULT_RULES,
  FALLBACK_RULE_ID,
  getRuleDisplayLabel,
  isTimeInRange,
  matchActiveRule,
  normalizeTimeFeedSettings,
  parseMinutes,
} from '../src/modules/timeFeed/timeMatcher.js';

test('timeMatcher: parseMinutes parses valid HH:mm and rejects invalid inputs', () => {
  assert.equal(parseMinutes('00:00'), 0);
  assert.equal(parseMinutes('09:30'), 570);
  assert.equal(parseMinutes('23:59'), 1439);
  assert.equal(parseMinutes('24:00'), null);
  assert.equal(parseMinutes('12:60'), null);
  assert.equal(parseMinutes('invalid'), null);
});

test('timeMatcher: isTimeInRange handles normal and cross-midnight intervals', () => {
  assert.equal(isTimeInRange(parseMinutes('11:30'), '11:30', '13:30'), true);
  assert.equal(isTimeInRange(parseMinutes('12:15'), '11:30', '13:30'), true);
  assert.equal(isTimeInRange(parseMinutes('13:30'), '11:30', '13:30'), false);

  assert.equal(isTimeInRange(parseMinutes('22:30'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('23:45'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('00:15'), '22:30', '01:30'), true);
  assert.equal(isTimeInRange(parseMinutes('01:30'), '22:30', '01:30'), false);
  assert.equal(isTimeInRange(parseMinutes('15:00'), '22:30', '01:30'), false);
});

test('timeMatcher: matchActiveRule matches enabled rules and respects overrides', () => {
  const lunchDate = new Date('2026-11-15T12:10:00');
  const afternoonDate = new Date('2026-11-15T15:00:00');
  const midnightDate = new Date('2026-11-15T00:45:00');

  assert.equal(matchActiveRule(DEFAULT_RULES, lunchDate, 'auto')?.id, 'lunch_meal');
  assert.equal(matchActiveRule(DEFAULT_RULES, afternoonDate, 'auto'), null);
  assert.equal(matchActiveRule(DEFAULT_RULES, midnightDate, 'auto')?.id, 'late_night');
  assert.equal(matchActiveRule(DEFAULT_RULES, lunchDate, 'native'), null);
  assert.equal(matchActiveRule(DEFAULT_RULES, afternoonDate, 'morning_news')?.id, 'morning_news');

  const disabledLunchRules = DEFAULT_RULES.map((r) =>
    r.id === 'lunch_meal' ? { ...r, enabled: false } : r
  );
  assert.equal(matchActiveRule(disabledLunchRules, lunchDate, 'auto'), null);
  assert.equal(getRuleDisplayLabel({ name: '午饭下饭', emoji: '🍚' }), '🍚 午饭下饭');
  assert.equal(getRuleDisplayLabel(null), '原生首页');
});

test('timeMatcher: fallback default rule applies outside A/B/C time slots and yields to matched slots', () => {
  const mealRules = [
    { id: 'breakfast', name: '早饭', enabled: true, startTime: '07:30', endTime: '08:30', keywords: ['早报'] },
    { id: 'lunch', name: '午饭', enabled: true, startTime: '11:30', endTime: '13:00', keywords: ['下饭'] },
    { id: 'dinner', name: '晚饭', enabled: true, startTime: '18:00', endTime: '19:30', keywords: ['美食'] },
  ];

  const fallbackEnabled = {
    enabled: true,
    name: '默认精选',
    emoji: '🏷️',
    keywords: ['知识科普'],
    regionIds: [],
    excludeKeywords: [],
  };

  // 1. Inside A/B/C -> time-slot rule takes priority over fallback
  const duringBreakfast = matchActiveRule(mealRules, new Date('2026-12-02T08:00:00'), 'auto', fallbackEnabled);
  assert.equal(duringBreakfast?.id, 'breakfast');
  assert.equal(duringBreakfast?.isFallback, false);

  const duringLunch = matchActiveRule(mealRules, new Date('2026-12-02T12:15:00'), 'auto', fallbackEnabled);
  assert.equal(duringLunch?.id, 'lunch');
  assert.equal(duringLunch?.isFallback, false);

  // 2. Outside A/B/C (morning gap 10:00, afternoon gap 15:30, late evening 21:45) -> fallback applies!
  for (const t of ['10:00:00', '15:30:00', '21:45:00']) {
    const matched = matchActiveRule(mealRules, new Date(`2026-12-02T${t}`), 'auto', fallbackEnabled);
    assert.equal(matched?.id, FALLBACK_RULE_ID);
    assert.equal(matched?.isFallback, true);
    assert.deepEqual(matched?.keywords, ['知识科普']);
  }

  // 3. When fallback is disabled -> outside A/B/C returns null (native homepage)
  const fallbackDisabled = { ...fallbackEnabled, enabled: false };
  assert.equal(
    matchActiveRule(mealRules, new Date('2026-12-02T15:30:00'), 'auto', fallbackDisabled),
    null
  );

  // 4. Native override still overrides fallback
  assert.equal(
    matchActiveRule(mealRules, new Date('2026-12-02T15:30:00'), 'native', fallbackEnabled),
    null
  );

  // 5. Manual override to FALLBACK_RULE_ID works even during lunch
  const forcedFallback = matchActiveRule(
    mealRules,
    new Date('2026-12-02T12:15:00'),
    FALLBACK_RULE_ID,
    fallbackEnabled
  );
  assert.equal(forcedFallback?.id, FALLBACK_RULE_ID);
  assert.equal(forcedFallback?.isFallback, true);

  // 6. Empty fallback (no keywords and no regions) returns null safely
  assert.equal(
    matchActiveRule(mealRules, new Date('2026-12-02T15:30:00'), 'auto', {
      enabled: true,
      name: '空规则',
      keywords: [],
      regionIds: [],
    }),
    null
  );

  // 7. normalizeTimeFeedSettings backfills fallbackRule for legacy stored settings
  const normalized = normalizeTimeFeedSettings({ overrideRuleId: 'auto', rules: mealRules });
  assert.equal(normalized.fallbackRule.id, FALLBACK_RULE_ID);
  assert.equal(normalized.fallbackRule.isFallback, true);
  assert.equal(normalized.rules.length, 3);
});

test('feedService: normalizes live rooms, filters offline rooms, and deduplicates mixed video + live feeds', () => {
  assert.equal(DEFAULT_FALLBACK_RULE.enabled, true);
  assert.equal(DEFAULT_FALLBACK_RULE.includeLive, true);
  assert.deepEqual(DEFAULT_FALLBACK_RULE.keywords, ['学习音乐', '励志电影', '网络自习室']);

  // Offline room (live_status = 0) should be filtered out
  assert.equal(
    normalizeLiveRoomItem({ roomid: 1001, live_status: 0, title: '未开播自习室', uname: '主播A' }),
    null
  );

  // Active live room (live_status = 1) should be normalized properly
  const liveItem = normalizeLiveRoomItem({
    roomid: 223344,
    live_status: 1,
    title: '<em class="keyword">网络自习室</em> 沉浸陪伴学习',
    uname: '学习馆长',
    user_cover: '//i0.hdslb.com/live_cover.jpg',
    online: 18600,
    cate_name: '陪伴学习',
  });
  assert.equal(liveItem?.isLive, true);
  assert.equal(liveItem?.url, 'https://live.bilibili.com/223344');
  assert.equal(liveItem?.title, '网络自习室 沉浸陪伴学习');
  assert.equal(liveItem?.pic, 'https://i0.hdslb.com/live_cover.jpg');
  assert.equal(liveItem?.duration, '陪伴学习');

  const mixedInput = [
    { bvid: 'BV1', title: '专注学习音乐合集', author: '音乐台' },
    { bvid: 'BV1', title: '专注学习音乐合集', author: '音乐台' },
    liveItem,
    { ...liveItem }, // duplicate live room
    { id: 'live:999', roomid: '999', isLive: true, title: '整蛊直播间', author: '搞怪主播' },
    { bvid: 'BV2', title: '高分励志电影混剪', author: '影视君' },
  ];
  const result = filterAndDeduplicateVideos(mixedInput, ['恐怖', '整蛊']);
  assert.deepEqual(
    result.map((v) => v.id || v.bvid),
    ['BV1', 'live:223344', 'BV2']
  );
});
