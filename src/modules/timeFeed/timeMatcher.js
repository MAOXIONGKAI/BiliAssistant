/**
 * Time-slot matching logic, fallback default rule, and presets for the TimeFeed module.
 */

export const COMMON_REGIONS = [
  { rid: 202, name: '资讯 · 热点' },
  { rid: 203, name: '资讯 · 环球' },
  { rid: 76, name: '美食 · 美食制作' },
  { rid: 212, name: '美食 · 美食侦探' },
  { rid: 138, name: '生活 · 搞笑' },
  { rid: 21, name: '生活 · 日常' },
  { rid: 201, name: '知识 · 科学科普' },
  { rid: 124, name: '知识 · 社科心理' },
  { rid: 28, name: '音乐 · 原创音乐' },
  { rid: 95, name: '科技 · 数码' },
];

export const FALLBACK_RULE_ID = 'fallback_default';

export const DEFAULT_FALLBACK_RULE = {
  id: FALLBACK_RULE_ID,
  isFallback: true,
  enabled: true,
  name: '自习与充电',
  emoji: '📚',
  keywords: ['学习音乐', '励志电影', '网络自习室'],
  includeLive: true,
  regionIds: [],
  excludeKeywords: ['鬼畜', '整蛊'],
};

export const DEFAULT_RULES = [
  {
    id: 'morning_news',
    name: '早间新闻',
    emoji: '📰',
    enabled: true,
    startTime: '06:30',
    endTime: '09:30',
    keywords: ['今日新闻', '早报', '时事热点', '科技新闻'],
    regionIds: [202, 203],
    excludeKeywords: ['鬼畜', '整蛊'],
  },
  {
    id: 'lunch_meal',
    name: '午饭下饭',
    emoji: '🍚',
    enabled: true,
    startTime: '11:30',
    endTime: '13:30',
    keywords: ['下饭视频', '美食探店', '搞笑日常', '干饭人'],
    regionIds: [76, 212],
    excludeKeywords: ['恐怖', '惊悚', '鬼畜'],
  },
  {
    id: 'dinner_meal',
    name: '晚饭下饭',
    emoji: '🍜',
    enabled: true,
    startTime: '17:30',
    endTime: '19:30',
    keywords: ['下饭视频', '夜市美食', '搞笑合集', '日常vlog'],
    regionIds: [76, 138],
    excludeKeywords: ['恐怖', '惊悚'],
  },
  {
    id: 'late_night',
    name: '深夜放松',
    emoji: '🌙',
    enabled: true,
    startTime: '22:30',
    endTime: '01:30',
    keywords: ['助眠', '轻音乐', '白噪音', '深夜电台'],
    regionIds: [28],
    excludeKeywords: ['鬼畜', '惊悚', '尖叫'],
  },
];

export const DEFAULT_TIME_FEED_SETTINGS = {
  overrideRuleId: 'auto', // 'auto' | 'native' | 'fallback_default' | <rule.id>
  fallbackRule: DEFAULT_FALLBACK_RULE,
  rules: DEFAULT_RULES,
};

function isLegacyUntouchedFallback(fb) {
  if (!fb || typeof fb !== 'object') return true;
  return (
    fb.enabled === false &&
    fb.name === '默认精选' &&
    Array.isArray(fb.keywords) &&
    fb.keywords.length === 1 &&
    fb.keywords[0] === '知识科普'
  );
}

/**
 * Normalize stored TimeFeed settings so `fallbackRule` and `rules` are always complete.
 */
export function normalizeTimeFeedSettings(raw = {}) {
  const storedFallback = isLegacyUntouchedFallback(raw?.fallbackRule)
    ? {}
    : raw.fallbackRule;

  return {
    ...structuredClone(DEFAULT_TIME_FEED_SETTINGS),
    ...(raw || {}),
    rules: Array.isArray(raw?.rules) ? raw.rules : structuredClone(DEFAULT_RULES),
    fallbackRule: {
      ...structuredClone(DEFAULT_FALLBACK_RULE),
      ...storedFallback,
      id: FALLBACK_RULE_ID,
      isFallback: true,
    },
  };
}

/**
 * Check whether a fallback rule has valid content sources (at least one keyword or region).
 */
export function hasRuleContentSource(rule) {
  if (!rule || typeof rule !== 'object') return false;
  const hasKeywords =
    Array.isArray(rule.keywords) &&
    rule.keywords.some((k) => String(k).trim().length > 0);
  const hasRegions =
    Array.isArray(rule.regionIds) &&
    rule.regionIds.some((id) => Number.isFinite(Number(id)));
  return hasKeywords || hasRegions;
}

/**
 * Parse "HH:mm" string into minutes since midnight (0 - 1439).
 * Returns null if invalid.
 */
export function parseMinutes(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Check whether nowMinutes falls within [startTime, endTime).
 * Supports cross-midnight intervals such as 22:30 -> 01:30.
 */
export function isTimeInRange(nowMinutes, startTime, endTime) {
  const start = parseMinutes(startTime);
  const end = parseMinutes(endTime);
  if (start === null || end === null || typeof nowMinutes !== 'number') {
    return false;
  }
  if (start === end) {
    return true;
  }
  if (start < end) {
    return nowMinutes >= start && nowMinutes < end;
  }
  return nowMinutes >= start || nowMinutes < end;
}

/**
 * Match the active rule for the given Date, override setting, and optional fallback rule.
 * Priority in 'auto' mode:
 *   1. First enabled time-slot rule covering `date`
 *   2. `fallbackRule` if enabled and configured with at least one tag/keyword or region
 *   3. `null` (Bilibili native homepage)
 */
export function matchActiveRule(
  rules,
  date = new Date(),
  overrideRuleId = 'auto',
  fallbackRule = null
) {
  if (overrideRuleId === 'native') return null;

  if (overrideRuleId === FALLBACK_RULE_ID) {
    return hasRuleContentSource(fallbackRule)
      ? { ...fallbackRule, id: FALLBACK_RULE_ID, isFallback: true }
      : null;
  }

  const safeRules = Array.isArray(rules) ? rules : [];

  if (overrideRuleId && overrideRuleId !== 'auto') {
    const forced = safeRules.find((r) => r && r.id === overrideRuleId);
    return forced ? { ...forced, isFallback: false } : null;
  }

  const nowMinutes = date.getHours() * 60 + date.getMinutes();
  const matchedTimeSlot = safeRules.find(
    (rule) =>
      rule &&
      rule.enabled !== false &&
      isTimeInRange(nowMinutes, rule.startTime, rule.endTime)
  );

  if (matchedTimeSlot) {
    return { ...matchedTimeSlot, isFallback: false };
  }

  if (fallbackRule && fallbackRule.enabled === true && hasRuleContentSource(fallbackRule)) {
    return {
      ...fallbackRule,
      id: FALLBACK_RULE_ID,
      isFallback: true,
    };
  }

  return null;
}

/**
 * Format rule label for UI display.
 */
export function getRuleDisplayLabel(rule) {
  if (!rule) return '原生首页';
  const emoji = rule.emoji ? `${rule.emoji} ` : '';
  return `${emoji}${rule.name}`;
}
