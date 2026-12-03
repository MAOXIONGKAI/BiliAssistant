import {
  fetchBiliJson,
  formatDuration,
  normalizePicUrl,
  stripHtmlTags,
} from '../../core/biliApi.js';
import { MAX_REMINDER_ITEMS_CAP } from './meta.js';

/**
 * Parse `bili_jct` CSRF token from `document.cookie`.
 */
export function extractCsrfFromCookie(cookieStr = '') {
  const match = /(?:^|;\s*)bili_jct=([^;]+)/.exec(String(cookieStr || ''));
  return match ? decodeURIComponent(match[1].trim()) : '';
}

/**
 * Format how many days ago an item was added into WatchLater.
 */
export function formatAddedDaysAgo(addAtSec, nowMs = Date.now()) {
  const ts = Number(addAtSec);
  if (!Number.isFinite(ts) || ts <= 0) return '较早前放入';

  const diffSec = Math.max(0, Math.floor(nowMs / 1000 - ts));
  const days = Math.floor(diffSec / 86400);
  if (days >= 1) return `${days} 天前放入`;

  const hours = Math.floor(diffSec / 3600);
  if (hours >= 1) return `${hours} 小时前放入`;
  return '刚刚放入';
}

/**
 * Normalize a raw Bilibili `toview/web` item.
 */
export function normalizeWatchLaterItem(raw, nowMs = Date.now()) {
  if (!raw || (!raw.aid && !raw.bvid)) return null;
  const key = raw.bvid ? String(raw.bvid) : `av${raw.aid}`;
  const addAt = Number(raw.add_at) || 0;
  const ageDays = addAt > 0 ? Math.max(0, (nowMs / 1000 - addAt) / 86400) : 0;
  const isInvalid = Number(raw.state) < 0;

  const url = raw.bvid
    ? `https://www.bilibili.com/video/${raw.bvid}`
    : `https://www.bilibili.com/video/av${raw.aid}`;

  return {
    key,
    aid: raw.aid ? String(raw.aid) : '',
    bvid: raw.bvid ? String(raw.bvid) : '',
    title: isInvalid ? `（失效视频）${stripHtmlTags(raw.title || '')}` : stripHtmlTags(raw.title || '未命名视频'),
    pic: normalizePicUrl(raw.pic || ''),
    author: stripHtmlTags(raw.owner?.name || '未知UP主'),
    duration: formatDuration(raw.duration || 0),
    addAt,
    ageDays,
    addedLabel: formatAddedDaysAgo(addAt, nowMs),
    viewed: Boolean(raw.viewed),
    isInvalid,
    url,
  };
}

/**
 * Filter, sort (oldest `add_at` first), and cap overdue WatchLater videos to at most 5 items.
 */
export function selectOverdueWatchLaterItems(
  rawList,
  {
    staleDays = 7,
    maxItems = MAX_REMINDER_ITEMS_CAP,
    snoozeMap = {},
    skipViewed = false,
    nowMs = Date.now(),
  } = {}
) {
  const safeList = Array.isArray(rawList) ? rawList : [];
  const normalizedAll = safeList
    .map((item) => normalizeWatchLaterItem(item, nowMs))
    .filter(Boolean);

  const minAgeDays = Math.max(0, Number(staleDays) || 0);
  const effectiveCap = Math.min(
    MAX_REMINDER_ITEMS_CAP,
    Math.max(1, Math.floor(Number(maxItems) || MAX_REMINDER_ITEMS_CAP))
  );

  const overdue = normalizedAll.filter((item) => {
    if (skipViewed && item.viewed) return false;
    const snoozedUntil = Number(snoozeMap?.[item.key]) || 0;
    if (snoozedUntil > nowMs) return false;
    return item.ageDays >= minAgeDays;
  });

  // Oldest forgotten items first (`addAt` ascending)
  overdue.sort((a, b) => (a.addAt || 0) - (b.addAt || 0));

  return {
    totalWatchLaterCount: normalizedAll.length,
    totalOverdueCount: overdue.length,
    selectedItems: overdue.slice(0, effectiveCap),
  };
}

/**
 * Verify whether user is currently logged into Bilibili.
 */
export async function checkBiliLoginStatus() {
  try {
    const json = await fetchBiliJson('https://api.bilibili.com/x/web-interface/nav');
    return {
      isLogin: Boolean(json?.code === 0 && json?.data?.isLogin),
      uname: json?.data?.uname || '',
      mid: json?.data?.mid || null,
    };
  } catch {
    return { isLogin: false, uname: '', mid: null };
  }
}

/**
 * Fetch the logged-in user's WatchLater (`稍后再看`) list.
 */
export async function fetchWatchLaterList() {
  const json = await fetchBiliJson('https://api.bilibili.com/x/v2/history/toview/web');
  if (json?.code === -101) {
    return { notLoggedIn: true, list: [], count: 0 };
  }
  if (json?.code !== 0) {
    throw new Error(json?.message || `获取稍后再看列表失败 (code ${json?.code})`);
  }
  const list = Array.isArray(json?.data?.list) ? json.data.list : [];
  return {
    notLoggedIn: false,
    count: Number(json?.data?.count) || list.length,
    list,
  };
}

/**
 * Delete a specific video from Bilibili's WatchLater (`稍后再看`) folder.
 */
export async function deleteFromWatchLater({ aid, bvid, csrf }) {
  if (!csrf) {
    throw new Error('未检测到 B 站登录凭证 (bili_jct)，请刷新页面后重试');
  }
  const params = new URLSearchParams();
  if (aid) {
    params.set('aid', String(aid));
  } else if (bvid) {
    params.set('bvid', String(bvid));
  } else {
    throw new Error('缺少视频 ID');
  }
  params.set('csrf', csrf);

  const res = await fetch('https://api.bilibili.com/x/v2/history/toview/del', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    },
    body: params.toString(),
  });

  if (!res.ok) {
    throw new Error(`删除请求失败 (HTTP ${res.status})`);
  }

  const json = await res.json();
  // 90003 means already deleted / non-existent, treat as success
  if (json?.code !== 0 && json?.code !== 90003) {
    throw new Error(json?.message || `移出稍后再看失败 (code ${json?.code})`);
  }
  return { ok: true };
}
