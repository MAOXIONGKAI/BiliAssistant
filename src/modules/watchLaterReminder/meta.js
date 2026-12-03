export const MAX_REMINDER_ITEMS_CAP = 5;

export const DEFAULT_WATCH_LATER_SETTINGS = {
  // Minimum days in WatchLater before reminding (0 = remind all items regardless of age)
  staleDays: 7,
  // Maximum videos reminded per Bilibili visit (strictly capped at 5)
  maxItemsPerVisit: 5,
  // Hours to snooze an item when user clicks "待会儿看"
  snoozeHours: 24,
  // Automatically remove from WatchLater after opening via "现在看"
  removeOnWatchNow: true,
  // Skip items already marked as watched in WatchLater
  skipViewed: false,
};

export function normalizeWatchLaterSettings(raw = {}) {
  const staleDays = Number.isFinite(Number(raw?.staleDays))
    ? Math.min(365, Math.max(0, Math.floor(Number(raw.staleDays))))
    : DEFAULT_WATCH_LATER_SETTINGS.staleDays;

  const maxItemsPerVisit = Number.isFinite(Number(raw?.maxItemsPerVisit))
    ? Math.min(MAX_REMINDER_ITEMS_CAP, Math.max(1, Math.floor(Number(raw.maxItemsPerVisit))))
    : DEFAULT_WATCH_LATER_SETTINGS.maxItemsPerVisit;

  const snoozeHours = Number.isFinite(Number(raw?.snoozeHours))
    ? Math.min(720, Math.max(1, Math.floor(Number(raw.snoozeHours))))
    : DEFAULT_WATCH_LATER_SETTINGS.snoozeHours;

  return {
    ...DEFAULT_WATCH_LATER_SETTINGS,
    ...(raw || {}),
    staleDays,
    maxItemsPerVisit,
    snoozeHours,
    removeOnWatchNow: raw?.removeOnWatchNow !== false,
    skipViewed: Boolean(raw?.skipViewed),
  };
}

export const watchLaterReminderMeta = {
  id: 'watchLaterReminder',
  name: '稍后再看积压提醒',
  shortName: '稍后再看',
  icon: '🗂️',
  description: '登录 B 站后扫描「稍后再看」中积压超过指定天数的视频（每次最多提醒 5 个），一键决定现在看、待会儿看或移出列表。',
  defaultEnabled: true,
  defaultSettings: DEFAULT_WATCH_LATER_SETTINGS,
  capabilities: {
    popupCard: true,
    optionsSection: true,
    contentScript: true,
  },
};
