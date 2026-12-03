import {
  fetchBiliJson,
  fetchBiliWbiJson,
  formatDuration,
  normalizePicUrl,
  stripHtmlTags,
} from '../../core/biliApi.js';
import { normalizeUpUsers } from './timeMatcher.js';

/**
 * Extract numeric Bilibili mid (UID) from raw digits, "UID:12345", or a space.bilibili.com URL.
 * Returns null if input looks like a nickname rather than a UID/URL.
 */
export function parseMidFromInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return raw;

  const uidPrefix = /^uid[:：\s]*(\d+)$/i.exec(raw);
  if (uidPrefix) return uidPrefix[1];

  const spaceMatch = /space\.bilibili\.com\/(\d+)/i.exec(raw);
  if (spaceMatch) return spaceMatch[1];

  return null;
}

/**
 * Format Unix publish timestamp (seconds) into concise relative Chinese label.
 */
export function formatRelativePubdate(pubdateSec, nowMs = Date.now()) {
  const ts = Number(pubdateSec);
  if (!Number.isFinite(ts) || ts <= 0) return '';

  const diffSec = Math.max(0, Math.floor(nowMs / 1000 - ts));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  if (diffSec < 172800) return '昨天';
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}天前`;

  const date = new Date(ts * 1000);
  const nowDate = new Date(nowMs);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  if (date.getFullYear() === nowDate.getFullYear()) {
    return `${mm}-${dd}`;
  }
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function normalizeSearchItem(item) {
  if (!item?.bvid) return null;
  return {
    id: `video:${item.bvid}`,
    bvid: item.bvid,
    type: 'video',
    isLive: false,
    isSubscribedUp: false,
    title: stripHtmlTags(item.title),
    pic: normalizePicUrl(item.pic),
    author: item.author || '未知UP主',
    play: Number(item.play) || 0,
    duration: formatDuration(item.duration),
    pubdate: Number(item.pubdate) || 0,
    url: `https://www.bilibili.com/video/${item.bvid}`,
    sourceTag: '关键词',
  };
}

export function normalizeRegionItem(item) {
  if (!item?.bvid) return null;
  return {
    id: `video:${item.bvid}`,
    bvid: item.bvid,
    type: 'video',
    isLive: false,
    isSubscribedUp: false,
    title: stripHtmlTags(item.title),
    pic: normalizePicUrl(item.pic),
    author: item.owner?.name || '未知UP主',
    play: Number(item.stat?.view) || 0,
    duration: formatDuration(item.duration),
    pubdate: Number(item.pubdate) || 0,
    url: `https://www.bilibili.com/video/${item.bvid}`,
    sourceTag: item.tname || '分区',
  };
}

export function normalizeUpArchiveItem(item, upUser) {
  if (!item?.bvid) return null;
  const fallbackName = upUser?.name && !String(upUser.name).startsWith('UID:')
    ? upUser.name
    : item.author || item.owner?.name || `UID:${upUser?.mid || ''}`;

  return {
    id: `video:${item.bvid}`,
    bvid: item.bvid,
    type: 'video',
    isLive: false,
    isSubscribedUp: true,
    upMid: String(upUser?.mid || ''),
    title: stripHtmlTags(item.title),
    pic: normalizePicUrl(item.pic),
    author: stripHtmlTags(fallbackName),
    play: Number(item.stat?.view ?? item.play) || 0,
    duration: formatDuration(item.duration ?? item.length),
    pubdate: Number(item.pubdate ?? item.created) || 0,
    url: `https://www.bilibili.com/video/${item.bvid}`,
    sourceTag: '关注UP',
  };
}

export function normalizeLiveRoomItem(item) {
  const roomid = item?.roomid || item?.room_id;
  const liveStatus = Number(item?.live_status ?? 0);
  if (!roomid || (liveStatus !== 1 && liveStatus !== 2)) {
    return null;
  }

  return {
    id: `live:${roomid}`,
    roomid: String(roomid),
    type: 'live',
    isLive: true,
    isSubscribedUp: false,
    liveStatus,
    title: stripHtmlTags(item.title),
    pic: normalizePicUrl(item.user_cover || item.cover || item.system_cover),
    author: stripHtmlTags(item.uname) || '未知主播',
    play: Number(item.online) || 0,
    duration: item.cate_name ? stripHtmlTags(item.cate_name) : '',
    pubdate: 0,
    url: `https://live.bilibili.com/${roomid}`,
    sourceTag: liveStatus === 2 ? '轮播中' : '直播中',
  };
}

/**
 * Fetch latest video submissions for a specific UP creator (`{ mid, name }`).
 * Uses `recArchivesByKeywords` (newest-first, resilient against -352 risk control)
 * with fallback to WBI-signed `space/wbi/arc/search`.
 */
export async function fetchUpLatestVideos(upUser, page = 1) {
  const mid = String(upUser?.mid || '').trim();
  if (!/^\d+$/.test(mid)) return [];

  // Primary: series/recArchivesByKeywords sorted by pubdate
  try {
    const res = await fetchBiliJson(
      `https://api.bilibili.com/x/series/recArchivesByKeywords?mid=${encodeURIComponent(mid)}&keywords=&ps=12&pn=${page}&orderby=pubdate`
    );
    const archives = res?.data?.archives;
    if (res?.code === 0 && Array.isArray(archives) && archives.length > 0) {
      return archives
        .map((item) => normalizeUpArchiveItem(item, upUser))
        .filter(Boolean);
    }
  } catch {
    // Fall through to WBI space search
  }

  // Fallback: WBI space archive search
  try {
    const wbiRes = await fetchBiliWbiJson('https://api.bilibili.com/x/space/wbi/arc/search', {
      mid,
      ps: 12,
      pn: page,
      order: 'pubdate',
      dm_img_list: '[]',
      dm_img_str: 'V2ViR0wgMS4w',
      dm_cover_img_str: 'QU5HTEUgKEFwcGxlLCBBcHBsZSBNMSwgT3BlbkdMIDQuMSk',
    });
    const vlist = wbiRes?.data?.list?.vlist;
    if (wbiRes?.code === 0 && Array.isArray(vlist)) {
      return vlist
        .map((item) => normalizeUpArchiveItem(item, upUser))
        .filter(Boolean);
    }
  } catch {
    // Ignore
  }

  return [];
}

/**
 * Fetch the logged-in Bilibili user's followed UP creators (supports optional keyword filtering).
 */
export async function fetchMyFollowedUpUsers({ page = 1, pageSize = 40, keyword = '' } = {}) {
  const nav = await fetchBiliJson('https://api.bilibili.com/x/web-interface/nav');
  if (nav?.code !== 0 || !nav?.data?.isLogin || !nav?.data?.mid) {
    throw new Error('请先在当前浏览器登录 B 站后再读取关注列表（也可直接搜索昵称或粘贴 UID）');
  }

  const myMid = nav.data.mid;
  const kw = String(keyword || '').trim();
  const endpoint = kw
    ? `https://api.bilibili.com/x/relation/followings/search?vmid=${encodeURIComponent(myMid)}&name=${encodeURIComponent(kw)}&pn=${page}&ps=${pageSize}`
    : `https://api.bilibili.com/x/relation/followings?vmid=${encodeURIComponent(myMid)}&pn=${page}&ps=${pageSize}&order_type=attention`;

  const res = await fetchBiliJson(endpoint);
  if (res?.code !== 0) {
    throw new Error(res?.message || '读取关注列表失败');
  }

  const list = Array.isArray(res?.data?.list) ? res.data.list : [];
  return list
    .filter((u) => u && u.mid)
    .map((u) => ({
      mid: String(u.mid),
      name: stripHtmlTags(u.uname || `UID:${u.mid}`),
      face: normalizePicUrl(u.face || ''),
      sign: stripHtmlTags(u.sign || ''),
    }));
}

/**
 * Search Bilibili UP creators by nickname, or resolve directly when given a UID / space URL.
 */
export async function searchUpUsersOnBili(query) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const directMid = parseMidFromInput(trimmed);
  if (directMid) {
    try {
      const cardRes = await fetchBiliJson(
        `https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(directMid)}`
      );
      const card = cardRes?.data?.card;
      if (cardRes?.code === 0 && card?.mid) {
        return [
          {
            mid: String(card.mid),
            name: stripHtmlTags(card.name || `UID:${directMid}`),
            face: normalizePicUrl(card.face || ''),
            sign: stripHtmlTags(card.sign || ''),
            fans: Number(card.fans) || 0,
          },
        ];
      }
    } catch {
      // Fallback to raw UID entry so user isn't blocked even if card endpoint rate-limits
    }
    return [{ mid: directMid, name: `UID:${directMid}`, face: '', sign: '' }];
  }

  const res = await fetchBiliWbiJson('https://api.bilibili.com/x/web-interface/wbi/search/type', {
    search_type: 'bili_user',
    keyword: trimmed,
    page: 1,
    page_size: 15,
  });

  if (res?.code !== 0 || !Array.isArray(res?.data?.result)) {
    return [];
  }

  return res.data.result
    .filter((u) => u && u.mid)
    .map((u) => ({
      mid: String(u.mid),
      name: stripHtmlTags(u.uname || `UID:${u.mid}`),
      face: normalizePicUrl(u.upic || ''),
      sign: stripHtmlTags(u.usign || ''),
      fans: Number(u.fans) || 0,
    }));
}

export async function searchVideosByKeyword(keyword, page = 1) {
  try {
    const json = await fetchBiliWbiJson('https://api.bilibili.com/x/web-interface/wbi/search/type', {
      search_type: 'video',
      keyword,
      page,
      page_size: 20,
      order: 'totalrank',
    });
    if (json?.code !== 0 || !Array.isArray(json?.data?.result)) {
      return [];
    }
    return json.data.result.map(normalizeSearchItem).filter(Boolean);
  } catch {
    return [];
  }
}

export async function searchLiveRoomsByKeyword(keyword, page = 1) {
  try {
    const json = await fetchBiliWbiJson('https://api.bilibili.com/x/web-interface/wbi/search/type', {
      search_type: 'live',
      cover_type: 'user_cover',
      keyword,
      page,
      page_size: 12,
      order: 'online',
    });
    if (json?.code !== 0 || !json?.data?.result) {
      return [];
    }
    const rawRooms = Array.isArray(json.data.result)
      ? json.data.result
      : Array.isArray(json.data.result.live_room)
        ? json.data.result.live_room
        : [];
    return rawRooms.map(normalizeLiveRoomItem).filter(Boolean);
  } catch {
    return [];
  }
}

export async function fetchRegionVideos(rid, page = 1) {
  try {
    const json = await fetchBiliJson(
      `https://api.bilibili.com/x/web-interface/dynamic/region?rid=${encodeURIComponent(rid)}&pn=${page}&ps=20`
    );
    if (json?.code !== 0 || !Array.isArray(json?.data?.archives)) {
      return [];
    }
    return json.data.archives.map(normalizeRegionItem).filter(Boolean);
  } catch {
    return [];
  }
}

export function filterAndDeduplicateVideos(items, excludeKeywords = []) {
  const normalizedExcludes = (excludeKeywords || [])
    .map((k) => String(k).trim().toLowerCase())
    .filter(Boolean);

  const seen = new Set();
  const result = [];

  for (const item of items) {
    if (!item) continue;
    const uniqueKey = item.roomid
      ? `live:${item.roomid}`
      : item.bvid
        ? `video:${item.bvid}`
        : item.id;
    if (!uniqueKey || seen.has(uniqueKey)) continue;

    const haystack = `${item.title || ''} ${item.author || ''}`.toLowerCase();
    const blocked = normalizedExcludes.some((kw) => haystack.includes(kw));
    if (blocked) continue;

    seen.add(uniqueKey);
    result.push(item);
  }

  return result;
}

export function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Aggregate feed for a matched rule:
 * - Subscribed UP creators (`upUsers`) are fetched newest-first and prioritized at the front.
 * - Keyword videos, region videos, and optional live rooms fill the remaining slots.
 */
export async function fetchFeedForRule(rule, page = 1, limit = 25) {
  if (!rule) return [];

  const upUsers = normalizeUpUsers(rule.upUsers);
  const keywords = Array.isArray(rule.keywords)
    ? rule.keywords.map((k) => String(k).trim()).filter(Boolean)
    : [];
  const regionIds = Array.isArray(rule.regionIds)
    ? rule.regionIds.filter((id) => Number.isFinite(Number(id)))
    : [];
  const includeLive = Boolean(rule.includeLive);

  const upTasks = upUsers.slice(0, 12).map((u) => fetchUpLatestVideos(u, page));
  const videoTasks = [
    ...keywords.slice(0, 4).map((kw) => searchVideosByKeyword(kw, page)),
    ...regionIds.slice(0, 3).map((rid) => fetchRegionVideos(rid, page)),
  ];
  const liveTasks = includeLive
    ? keywords.slice(0, 4).map((kw) => searchLiveRoomsByKeyword(kw, page))
    : [];

  if (upTasks.length === 0 && videoTasks.length === 0 && liveTasks.length === 0) {
    return [];
  }

  const [upBatches, videoBatches, liveBatches] = await Promise.all([
    Promise.all(upTasks),
    Promise.all(videoTasks),
    Promise.all(liveTasks),
  ]);

  const hasOtherSources = videoTasks.length > 0 || liveTasks.length > 0;
  // Cap per-UP items when mixed with keywords so multiple UP creators share space evenly
  const perUpCap = hasOtherSources
    ? Math.max(2, Math.ceil(12 / Math.max(1, upUsers.length)))
    : limit;

  const rawUpVideos = upBatches.flatMap((list) => list.slice(0, perUpCap));
  const prioritizedUpVideos = filterAndDeduplicateVideos(rawUpVideos, rule.excludeKeywords).sort(
    (a, b) => (b.pubdate || 0) - (a.pubdate || 0)
  );

  // Pure UP creator subscription rule -> strictly chronological newest uploads!
  if (!hasOtherSources) {
    return prioritizedUpVideos.slice(0, limit);
  }

  const upSlots = prioritizedUpVideos.slice(0, Math.min(prioritizedUpVideos.length, Math.ceil(limit * 0.5)));
  const remainingLimit = Math.max(0, limit - upSlots.length);

  const filteredVideos = shuffleArray(
    filterAndDeduplicateVideos(videoBatches.flat(), rule.excludeKeywords)
  );

  let otherPool = filteredVideos;
  if (includeLive) {
    const filteredLives = shuffleArray(
      filterAndDeduplicateVideos(liveBatches.flat(), rule.excludeKeywords)
    );
    const maxLiveSlots = Math.max(3, Math.floor(remainingLimit * 0.36));
    const chosenLives = filteredLives.slice(0, maxLiveSlots);
    const chosenVideos = filteredVideos.slice(0, Math.max(0, remainingLimit - chosenLives.length));
    otherPool = shuffleArray([...chosenVideos, ...chosenLives]);
  }

  // Deduplicate across UP videos + discovery pool while preserving UP newest-first priority at top
  return filterAndDeduplicateVideos([...upSlots, ...otherPool], rule.excludeKeywords).slice(
    0,
    limit
  );
}
