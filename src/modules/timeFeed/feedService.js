import {
  fetchBiliJson,
  fetchBiliWbiJson,
  formatDuration,
  normalizePicUrl,
  stripHtmlTags,
} from '../../core/biliApi.js';

export function normalizeSearchItem(item) {
  if (!item?.bvid) return null;
  return {
    id: `video:${item.bvid}`,
    bvid: item.bvid,
    type: 'video',
    isLive: false,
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
    const uniqueKey = item.id || (item.roomid ? `live:${item.roomid}` : item.bvid);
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

export async function fetchFeedForRule(rule, page = 1, limit = 25) {
  if (!rule) return [];

  const keywords = Array.isArray(rule.keywords)
    ? rule.keywords.map((k) => String(k).trim()).filter(Boolean)
    : [];
  const regionIds = Array.isArray(rule.regionIds)
    ? rule.regionIds.filter((id) => Number.isFinite(Number(id)))
    : [];
  const includeLive = Boolean(rule.includeLive);

  const videoTasks = [
    ...keywords.slice(0, 4).map((kw) => searchVideosByKeyword(kw, page)),
    ...regionIds.slice(0, 3).map((rid) => fetchRegionVideos(rid, page)),
  ];

  const liveTasks = includeLive
    ? keywords.slice(0, 4).map((kw) => searchLiveRoomsByKeyword(kw, page))
    : [];

  if (videoTasks.length === 0 && liveTasks.length === 0) return [];

  const [videoBatches, liveBatches] = await Promise.all([
    Promise.all(videoTasks),
    Promise.all(liveTasks),
  ]);

  const filteredVideos = shuffleArray(
    filterAndDeduplicateVideos(videoBatches.flat(), rule.excludeKeywords)
  );

  if (!includeLive) {
    return filteredVideos.slice(0, limit);
  }

  const filteredLives = shuffleArray(
    filterAndDeduplicateVideos(liveBatches.flat(), rule.excludeKeywords)
  );

  // Mix videos and live rooms in a balanced proportion (~35% live streams max when both exist)
  const maxLiveSlots = Math.max(4, Math.floor(limit * 0.36));
  const chosenLives = filteredLives.slice(0, maxLiveSlots);
  const chosenVideos = filteredVideos.slice(0, Math.max(0, limit - chosenLives.length));

  return shuffleArray([...chosenVideos, ...chosenLives]).slice(0, limit);
}
