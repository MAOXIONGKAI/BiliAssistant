import {
  fetchBiliJson,
  fetchBiliWbiJson,
  normalizePicUrl,
} from '../../core/biliApi.js';

export function isSupportedVideoUrl(urlInput) {
  try {
    const url = urlInput instanceof URL ? urlInput : new URL(String(urlInput));
    if (url.hostname !== 'www.bilibili.com') return false;
    return /^\/(video|bangumi\/play|list)\//i.test(url.pathname);
  } catch {
    return false;
  }
}

export function parseVideoIdentifier(urlStr) {
  let url;
  try {
    url = urlStr instanceof URL ? urlStr : new URL(String(urlStr));
  } catch {
    return null;
  }

  const path = url.pathname;
  const pParam = parseInt(url.searchParams.get('p') || '1', 10);
  const p = Number.isFinite(pParam) && pParam > 0 ? pParam : 1;

  // 1. Standard /video/BV... or /video/av...
  const bvMatch = path.match(/\/video\/(BV[a-zA-Z0-9]+)/i);
  if (bvMatch) {
    return { type: 'archive', bvid: bvMatch[1], p, key: `${bvMatch[1]}:p${p}` };
  }
  const avMatch = path.match(/\/video\/av(\d+)/i);
  if (avMatch) {
    return { type: 'archive', aid: avMatch[1], p, key: `av${avMatch[1]}:p${p}` };
  }

  // 2. Watchlater / playlist /list/... with ?bvid=BV...
  if (/^\/list\//i.test(path)) {
    const queryBvid = url.searchParams.get('bvid');
    if (queryBvid && /^BV[a-zA-Z0-9]+$/i.test(queryBvid)) {
      return { type: 'archive', bvid: queryBvid, p, key: `${queryBvid}:p${p}` };
    }
  }

  // 3. Bangumi /bangumi/play/ep... or /ss...
  const epMatch = path.match(/\/bangumi\/play\/ep(\d+)/i);
  if (epMatch) {
    return { type: 'bangumi', epId: epMatch[1], key: `ep${epMatch[1]}` };
  }
  const ssMatch = path.match(/\/bangumi\/play\/ss(\d+)/i);
  if (ssMatch) {
    return { type: 'bangumi', seasonId: ssMatch[1], key: `ss${ssMatch[1]}` };
  }

  return null;
}

export function pickBestSubtitle(subtitles) {
  if (!Array.isArray(subtitles) || subtitles.length === 0) return null;
  const priority = ['zh-CN', 'zh-Hans', 'ai-zh', 'zh-HK', 'zh-TW', 'zh', 'en', 'en-US'];
  for (const lang of priority) {
    const found = subtitles.find((s) => s.lan === lang && s.subtitle_url);
    if (found) return found;
  }
  return subtitles.find((s) => s.subtitle_url) || null;
}

async function fetchPlayerSubtitles({ aid, cid, epId }) {
  // Prefer WBI-signed player v2 endpoint first so AI subtitles are reliably returned
  try {
    const params = { aid, cid };
    if (epId) params.ep_id = epId;
    const wbiRes = await fetchBiliWbiJson('https://api.bilibili.com/x/player/wbi/v2', params);
    const list = wbiRes?.data?.subtitle?.subtitles;
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  } catch {
    // Fallback to standard player v2 below
  }

  try {
    const epPart = epId ? `&ep_id=${encodeURIComponent(epId)}` : '';
    const v2Res = await fetchBiliJson(
      `https://api.bilibili.com/x/player/v2?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}${epPart}`
    );
    const list = v2Res?.data?.subtitle?.subtitles;
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  } catch {
    // Ignore
  }

  return [];
}

async function extractArchiveData(idInfo, currentUrl) {
  const query = idInfo.bvid
    ? `bvid=${encodeURIComponent(idInfo.bvid)}`
    : `aid=${encodeURIComponent(idInfo.aid)}`;
  const viewRes = await fetchBiliJson(`https://api.bilibili.com/x/web-interface/view?${query}`);
  if (viewRes.code !== 0 || !viewRes.data) {
    throw new Error(viewRes.message || '获取视频信息失败');
  }

  const v = viewRes.data;
  const pages = Array.isArray(v.pages) ? v.pages : [];
  const targetPage = pages.find((pg) => pg.page === idInfo.p) || pages[0];
  const cid = targetPage ? targetPage.cid : v.cid;
  const duration = targetPage ? targetPage.duration : v.duration;
  const partTitle = pages.length > 1 && targetPage ? targetPage.part : '';

  const videoMeta = {
    key: `${v.bvid}:${cid}`,
    bvid: v.bvid,
    aid: v.aid,
    cid,
    title: v.title,
    partTitle,
    author: v.owner?.name || '未知UP主',
    pic: normalizePicUrl(v.pic),
    duration,
    desc: (v.desc || '').trim(),
    url: currentUrl,
  };

  const subtitles = await fetchPlayerSubtitles({ aid: v.aid, cid });
  const bestSub = pickBestSubtitle(subtitles);
  const subtitleUrl = bestSub?.subtitle_url ? normalizePicUrl(bestSub.subtitle_url) : null;
  const subtitleLang = bestSub ? bestSub.lan_doc || bestSub.lan : null;

  let tags = [];
  let hotComments = [];
  if (!subtitleUrl) {
    try {
      const tagRes = await fetchBiliJson(
        `https://api.bilibili.com/x/tag/archive/tags?bvid=${encodeURIComponent(v.bvid)}`
      );
      if (tagRes.code === 0 && Array.isArray(tagRes.data)) {
        tags = tagRes.data.slice(0, 10).map((t) => t.tag_name);
      }
    } catch {
      // Ignore
    }

    try {
      const replyRes = await fetchBiliJson(
        `https://api.bilibili.com/x/v2/reply/main?type=1&oid=${encodeURIComponent(v.aid)}&mode=3&ps=8`
      );
      if (replyRes.code === 0 && Array.isArray(replyRes.data?.replies)) {
        hotComments = replyRes.data.replies
          .slice(0, 8)
          .map((r) => r.content?.message?.trim())
          .filter(Boolean);
      }
    } catch {
      // Ignore
    }
  }

  return {
    meta: videoMeta,
    subtitleUrl,
    subtitleLang,
    tags,
    hotComments,
  };
}

async function extractBangumiData(idInfo, currentUrl) {
  const param = idInfo.epId
    ? `ep_id=${encodeURIComponent(idInfo.epId)}`
    : `season_id=${encodeURIComponent(idInfo.seasonId)}`;
  const res = await fetchBiliJson(`https://api.bilibili.com/pgc/view/web/season?${param}`);
  if (res.code !== 0 || !res.result) {
    throw new Error(res.message || '获取番剧/影视信息失败');
  }

  const season = res.result;
  const episodes = Array.isArray(season.episodes) ? season.episodes : [];
  const ep = idInfo.epId
    ? episodes.find((e) => String(e.ep_id) === String(idInfo.epId)) || episodes[0]
    : episodes[0];

  if (!ep) throw new Error('未找到当前剧集信息');

  const videoMeta = {
    key: `ep${ep.ep_id}:${ep.cid}`,
    bvid: ep.bvid || '',
    aid: ep.aid,
    cid: ep.cid,
    title: `${season.season_title || season.title} - ${ep.show_title || ep.long_title || ep.title}`,
    partTitle: '',
    author: season.up_info?.uname || 'B站番剧/影视',
    pic: normalizePicUrl(ep.cover || season.cover || ''),
    duration: Math.floor((ep.duration || 0) / 1000),
    desc: (season.evaluate || '').trim(),
    url: currentUrl,
  };

  const subtitles = await fetchPlayerSubtitles({
    aid: ep.aid,
    cid: ep.cid,
    epId: ep.ep_id,
  });
  const bestSub = pickBestSubtitle(subtitles);
  const subtitleUrl = bestSub?.subtitle_url ? normalizePicUrl(bestSub.subtitle_url) : null;

  return {
    meta: videoMeta,
    subtitleUrl,
    subtitleLang: bestSub ? bestSub.lan_doc || bestSub.lan : null,
    tags: Array.isArray(season.styles) ? season.styles : [],
    hotComments: [],
  };
}

export async function extractVideoFromUrl(urlStr) {
  const idInfo = parseVideoIdentifier(urlStr);
  if (!idInfo) return null;
  if (idInfo.type === 'bangumi') {
    return extractBangumiData(idInfo, String(urlStr));
  }
  return extractArchiveData(idInfo, String(urlStr));
}
