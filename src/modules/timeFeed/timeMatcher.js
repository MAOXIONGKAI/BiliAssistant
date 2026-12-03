/**
 * Time-slot matching logic (supporting multiple time ranges per rule),
 * UP creator subscriptions, fallback default rule, and presets for TimeFeed.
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
  upUsers: [],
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
    timeRanges: [{ startTime: '06:30', endTime: '09:30' }],
    startTime: '06:30',
    endTime: '09:30',
    keywords: ['今日新闻', '早报', '时事热点', '科技新闻'],
    upUsers: [],
    regionIds: [202, 203],
    excludeKeywords: ['鬼畜', '整蛊'],
  },
  {
    id: 'meal_time',
    name: '饭点下饭',
    emoji: '🍚',
    enabled: true,
    timeRanges: [
      { startTime: '11:30', endTime: '13:30' },
      { startTime: '17:30', endTime: '19:30' },
    ],
    startTime: '11:30',
    endTime: '13:30',
    keywords: ['下饭视频', '美食探店', '搞笑日常', '夜市美食'],
    upUsers: [],
    regionIds: [76, 212, 138],
    excludeKeywords: ['恐怖', '惊悚', '鬼畜'],
  },
  {
    id: 'late_night',
    name: '深夜放松',
    emoji: '🌙',
    enabled: true,
    timeRanges: [{ startTime: '22:30', endTime: '01:30' }],
    startTime: '22:30',
    endTime: '01:30',
    keywords: ['助眠', '轻音乐', '白噪音', '深夜电台'],
    upUsers: [],
    regionIds: [28],
    excludeKeywords: ['鬼畜', '惊悚', '尖叫'],
  },
];

export const DEFAULT_TIME_FEED_SETTINGS = {
  overrideRuleId: 'auto', // 'auto' | 'native' | 'fallback_default' | <rule.id>
  fallbackRule: DEFAULT_FALLBACK_RULE,
  rules: DEFAULT_RULES,
};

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
 * Normalize UP creator items (`{ mid, name, face }`).
 */
export function normalizeUpUsers(upUsers) {
  if (!Array.isArray(upUsers)) return [];
  const seen = new Set();
  const out = [];
  for (const u of upUsers) {
    if (!u) continue;
    const mid = String(typeof u === 'object' ? u.mid : u).trim();
    if (!/^\d+$/.test(mid) || seen.has(mid)) continue;
    seen.add(mid);
    out.push({
      mid,
      name: (typeof u === 'object' && u.name ? String(u.name).trim() : '') || `UID:${mid}`,
      face: typeof u === 'object' && u.face ? String(u.face).trim() : '',
    });
  }
  return out;
}

/**
 * Extract normalized array of `{ startTime, endTime }` ranges from a rule,
 * supporting both multi-range `rule.timeRanges` and legacy `rule.startTime` / `rule.endTime`.
 */
export function getRuleTimeRanges(rule) {
  if (!rule || typeof rule !== 'object') return [];

  if (Array.isArray(rule.timeRanges) && rule.timeRanges.length > 0) {
    const valid = rule.timeRanges
      .filter(
        (r) =>
          r &&
          parseMinutes(r.startTime) !== null &&
          parseMinutes(r.endTime) !== null
      )
      .map((r) => ({
        startTime: r.startTime.trim(),
        endTime: r.endTime.trim(),
      }));
    if (valid.length > 0) return valid;
  }

  if (parseMinutes(rule.startTime) !== null && parseMinutes(rule.endTime) !== null) {
    return [{ startTime: rule.startTime.trim(), endTime: rule.endTime.trim() }];
  }

  return [];
}

/**
 * Normalize a single time-slot rule so `timeRanges`, `startTime`/`endTime`, and `upUsers` are consistent.
 */
export function normalizeRule(rule) {
  if (!rule || typeof rule !== 'object') return null;
  const ranges = getRuleTimeRanges(rule);
  const first = ranges[0] || { startTime: '12:00', endTime: '13:00' };
  return {
    ...rule,
    timeRanges: ranges.length > 0 ? ranges : [first],
    startTime: first.startTime,
    endTime: first.endTime,
    keywords: Array.isArray(rule.keywords) ? rule.keywords : [],
    upUsers: normalizeUpUsers(rule.upUsers),
    regionIds: Array.isArray(rule.regionIds) ? rule.regionIds : [],
    excludeKeywords: Array.isArray(rule.excludeKeywords) ? rule.excludeKeywords : [],
  };
}

/**
 * Format all time ranges of a rule for compact display (e.g. "11:30-13:30, 17:30-19:30").
 */
export function formatRuleTimeRanges(rule, separator = ', ') {
  const ranges = getRuleTimeRanges(rule);
  if (ranges.length === 0) return '';
  return ranges.map((r) => `${r.startTime}-${r.endTime}`).join(separator);
}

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

function isUntouchedSplitMealRules(rules) {
  if (!Array.isArray(rules) || rules.length !== 4) return false;
  const ids = rules.map((r) => r?.id).join(',');
  if (ids !== 'morning_news,lunch_meal,dinner_meal,late_night') return false;
  const lunch = rules[1];
  const dinner = rules[2];
  return (
    lunch.startTime === '11:30' &&
    lunch.endTime === '13:30' &&
    dinner.startTime === '17:30' &&
    dinner.endTime === '19:30' &&
    !Array.isArray(lunch.timeRanges) &&
    !Array.isArray(lunch.upUsers)
  );
}

/**
 * Normalize stored TimeFeed settings so `fallbackRule`, `timeRanges`, and `upUsers` are always complete.
 */
export function normalizeTimeFeedSettings(raw = {}) {
  const storedFallback = isLegacyUntouchedFallback(raw?.fallbackRule)
    ? {}
    : raw.fallbackRule;

  let rawRules = Array.isArray(raw?.rules) ? raw.rules : structuredClone(DEFAULT_RULES);
  let overrideRuleId = raw?.overrideRuleId || 'auto';

  // Auto-upgrade untouched legacy split lunch/dinner defaults into the unified multi-slot `meal_time` preset
  if (isUntouchedSplitMealRules(rawRules)) {
    rawRules = structuredClone(DEFAULT_RULES);
    if (overrideRuleId === 'lunch_meal' || overrideRuleId === 'dinner_meal') {
      overrideRuleId = 'meal_time';
    }
  }

  return {
    ...structuredClone(DEFAULT_TIME_FEED_SETTINGS),
    ...(raw || {}),
    overrideRuleId,
    rules: rawRules.map(normalizeRule).filter(Boolean),
    fallbackRule: {
      ...structuredClone(DEFAULT_FALLBACK_RULE),
      ...storedFallback,
      upUsers: normalizeUpUsers(storedFallback?.upUsers),
      id: FALLBACK_RULE_ID,
      isFallback: true,
    },
  };
}

/**
 * Check whether a rule has at least one valid content source:
 * keywords, subscribed UP creators (`upUsers`), or Bilibili regions (`regionIds`).
 */
export function hasRuleContentSource(rule) {
  if (!rule || typeof rule !== 'object') return false;
  const hasKeywords =
    Array.isArray(rule.keywords) &&
    rule.keywords.some((k) => String(k).trim().length > 0);
  const hasUpUsers = normalizeUpUsers(rule.upUsers).length > 0;
  const hasRegions =
    Array.isArray(rule.regionIds) &&
    rule.regionIds.some((id) => Number.isFinite(Number(id)));
  return hasKeywords || hasUpUsers || hasRegions;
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
 * Supports multiple `timeRanges` per rule.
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
      ? {
          ...fallbackRule,
          upUsers: normalizeUpUsers(fallbackRule.upUsers),
          id: FALLBACK_RULE_ID,
          isFallback: true,
        }
      : null;
  }

  const safeRules = Array.isArray(rules) ? rules : [];

  if (overrideRuleId && overrideRuleId !== 'auto') {
    const forced = safeRules.find((r) => r && r.id === overrideRuleId);
    return forced ? { ...normalizeRule(forced), isFallback: false, matchedRange: null } : null;
  }

  const nowMinutes = date.getHours() * 60 + date.getMinutes();

  for (const rawRule of safeRules) {
    if (!rawRule || rawRule.enabled === false) continue;
    const ranges = getRuleTimeRanges(rawRule);
    const hitRange = ranges.find((r) => isTimeInRange(nowMinutes, r.startTime, r.endTime));
    if (hitRange) {
      return {
        ...normalizeRule(rawRule),
        isFallback: false,
        matchedRange: hitRange,
      };
    }
  }

  if (fallbackRule && fallbackRule.enabled === true && hasRuleContentSource(fallbackRule)) {
    return {
      ...fallbackRule,
      upUsers: normalizeUpUsers(fallbackRule.upUsers),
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
