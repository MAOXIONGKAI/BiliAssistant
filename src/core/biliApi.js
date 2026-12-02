/**
 * Shared Bilibili Web API & WBI Request Signing Toolkit.
 * Used across multiple modules (TimeFeed search/region feeds, AI Summary video/subtitle metadata, etc.).
 */

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

let wbiKeyCache = null;
const WBI_CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Standard RFC 1321 UTF-8 MD5 digest for WBI signing.
 */
export function md5(input) {
  const bytes = new TextEncoder().encode(String(input));
  const len = bytes.length;
  const wordCount = (((len + 8) >>> 6) + 1) * 16;
  const words = new Uint32Array(wordCount);

  for (let i = 0; i < len; i += 1) {
    words[i >>> 2] |= bytes[i] << ((i % 4) * 8);
  }
  words[len >>> 2] |= 0x80 << ((len % 4) * 8);
  words[wordCount - 2] = (len * 8) >>> 0;
  words[wordCount - 1] = Math.floor((len * 8) / 0x100000000);

  let a = 0x67452301;
  let b = 0xefcdab89;
  let c = 0x98badcfe;
  let d = 0x10325476;

  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  const add = (x, y) => (x + y) >>> 0;

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000);
  }

  for (let offset = 0; offset < wordCount; offset += 16) {
    let aa = a;
    let bb = b;
    let cc = c;
    let dd = d;

    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = (bb & cc) | (~bb & dd);
        g = i;
      } else if (i < 32) {
        f = (dd & bb) | (~dd & cc);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = bb ^ cc ^ dd;
        g = (3 * i + 5) % 16;
      } else {
        f = cc ^ (bb | ~dd);
        g = (7 * i) % 16;
      }

      const temp = dd;
      dd = cc;
      cc = bb;
      const sum = add(add(aa, f), add(K[i], words[offset + g]));
      bb = add(bb, rotl(sum, S[i]));
      aa = temp;
    }

    a = add(a, aa);
    b = add(b, bb);
    c = add(c, cc);
    d = add(d, dd);
  }

  return [a, b, c, d]
    .map((word) => {
      let hex = '';
      for (let i = 0; i < 4; i += 1) {
        hex += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
      }
      return hex;
    })
    .join('');
}

export function getMixinKey(orig) {
  return MIXIN_KEY_ENC_TAB.map((n) => orig[n])
    .join('')
    .slice(0, 32);
}

export function encWbi(params, imgKey, subKey, currTime = Math.round(Date.now() / 1000)) {
  const mixinKey = getMixinKey(imgKey + subKey);
  const signedParams = { ...params, wts: currTime };
  const chrFilter = /[!'()*]/g;

  const query = Object.keys(signedParams)
    .sort()
    .map((key) => {
      const value = String(signedParams[key]).replace(chrFilter, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');

  const wbiSign = md5(query + mixinKey);
  return `${query}&w_rid=${wbiSign}`;
}

export async function getWbiKeys() {
  if (wbiKeyCache && Date.now() - wbiKeyCache.fetchedAt < WBI_CACHE_TTL_MS) {
    return wbiKeyCache;
  }
  const res = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`获取 WBI 密钥失败 (HTTP ${res.status})`);
  }
  const json = await res.json();
  const wbiImg = json?.data?.wbi_img;
  if (!wbiImg?.img_url || !wbiImg?.sub_url) {
    throw new Error('WBI 密钥字段缺失');
  }
  const extractKey = (url) => url.slice(url.lastIndexOf('/') + 1, url.lastIndexOf('.'));
  wbiKeyCache = {
    imgKey: extractKey(wbiImg.img_url),
    subKey: extractKey(wbiImg.sub_url),
    fetchedAt: Date.now(),
  };
  return wbiKeyCache;
}

export async function fetchBiliJson(url) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function fetchBiliWbiJson(baseEndpoint, params = {}) {
  const { imgKey, subKey } = await getWbiKeys();
  const signedQuery = encWbi(params, imgKey, subKey);
  return fetchBiliJson(`${baseEndpoint}?${signedQuery}`);
}

export function stripHtmlTags(text) {
  return String(text || '').replace(/<[^>]*>/g, '').trim();
}

export function normalizePicUrl(url) {
  if (!url) return '';
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('http://')) return url.replace('http://', 'https://');
  return url;
}

export function formatDuration(duration) {
  if (typeof duration === 'string' && duration.includes(':')) return duration;
  const totalSec = Math.max(0, Math.floor(Number(duration) || 0));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatPlayCount(count) {
  const num = Number(count) || 0;
  if (num >= 100000000) return `${(num / 100000000).toFixed(1)}亿`;
  if (num >= 10000) return `${(num / 10000).toFixed(1)}万`;
  return String(num);
}
