import { formatPlayCount } from '../../core/biliApi.js';
import { MSG } from '../../core/constants.js';
import { notifyRuntime, sendRuntimeMessage } from '../../core/messageBus.js';
import { getModuleSettings } from '../../core/storage.js';
import { formatRelativePubdate } from './feedService.js';
import {
  DEFAULT_TIME_FEED_SETTINGS,
  formatRuleTimeRanges,
  getRuleDisplayLabel,
  matchActiveRule,
  normalizeTimeFeedSettings,
} from './timeMatcher.js';

const FEED_SELECTORS = [
  '.recommended-container_floor-aside',
  '.feed2',
  'main .bili-feed4-layout',
  '.bili-feed4-layout',
];

const ROOT_ID = 'ba-timefeed-root';
const HIDDEN_NATIVE_CLASS = 'ba-tf-hidden-native';

export function createTimeFeedContentModule() {
  let mounted = false;
  let renderGeneration = 0;
  let currentPage = 1;
  let temporarilyNative = false;
  let cachedFeedContainer = null;
  let messageListener = null;

  function findFeedContainer() {
    if (cachedFeedContainer && document.body.contains(cachedFeedContainer)) {
      return cachedFeedContainer;
    }
    for (const selector of FEED_SELECTORS) {
      const el = document.querySelector(selector);
      if (el) {
        cachedFeedContainer = el;
        return el;
      }
    }
    return null;
  }

  function waitForFeedContainer(timeoutMs = 8000) {
    return new Promise((resolve) => {
      const immediate = findFeedContainer();
      if (immediate) {
        resolve(immediate);
        return;
      }

      const observer = new MutationObserver(() => {
        const found = findFeedContainer();
        if (found) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(found);
        }
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });

      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(findFeedContainer());
      }, timeoutMs);
    });
  }

  function ensureRootContainer(feedContainer) {
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement('section');
      root.id = ROOT_ID;
      feedContainer.parentNode.insertBefore(root, feedContainer);
    }
    return root;
  }

  function createButton(label, className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className ? `ba-tf-btn ${className}` : 'ba-tf-btn';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderBanner(root, activeRule, options = {}) {
    const { isNative = false, loading = false, count = 0, liveCount = 0, upCount = 0 } = options;
    const banner = document.createElement('div');
    banner.className = isNative ? 'ba-tf-banner ba-tf-banner--native' : 'ba-tf-banner';

    const left = document.createElement('div');
    left.className = 'ba-tf-banner-left';

    const isFallback = Boolean(activeRule?.isFallback);
    const fallbackSummaryParts = [
      ...(activeRule?.upUsers || []).slice(0, 2).map((u) => `@${u.name}`),
      ...(activeRule?.keywords || []).slice(0, 3),
    ];
    const fallbackTagsText = fallbackSummaryParts.join(' / ') || activeRule?.name || '默认标签';

    const rangeLabel = activeRule?.matchedRange
      ? `${activeRule.matchedRange.startTime} - ${activeRule.matchedRange.endTime}`
      : formatRuleTimeRanges(activeRule, ' / ');

    const countParts = [];
    if (upCount > 0) countParts.push(`${upCount} 条关注UP最新`);
    const otherVideoCount = Math.max(0, count - liveCount - upCount);
    if (otherVideoCount > 0 || (upCount === 0 && liveCount === 0)) {
      countParts.push(`${otherVideoCount} 条主题视频`);
    }
    if (liveCount > 0) countParts.push(`${liveCount} 个直播间`);
    const countSummary = `已呈现 ${countParts.join(' + ')}`;

    const badge = document.createElement('span');
    badge.className = 'ba-tf-badge';
    badge.textContent = isNative
      ? 'B 站原生首页'
      : isFallback
        ? `当前模式：${getRuleDisplayLabel(activeRule)}（默认时段）`
        : `当前模式：${getRuleDisplayLabel(activeRule)}`;
    left.appendChild(badge);

    const meta = document.createElement('span');
    meta.className = 'ba-tf-meta';
    if (isNative) {
      meta.textContent = activeRule
        ? isFallback
          ? `当前处于默认兜底时段「${activeRule.name}」，已暂切回原生推荐`
          : `当前时段匹配「${activeRule.name}」，已暂切回原生推荐`
        : '当前时间未命中任何启用的时段规则';
    } else if (loading) {
      meta.textContent = isFallback
        ? `未命中特定时段 · 正在推送「${fallbackTagsText}」内容...`
        : `时段 ${rangeLabel} · 正在为你加载最新视频...`;
    } else {
      meta.textContent = isFallback
        ? `默认兜底时段（${fallbackTagsText}）· ${countSummary}`
        : `时段 ${rangeLabel} · ${countSummary}`;
    }
    left.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'ba-tf-banner-actions';

    if (!isNative && activeRule) {
      const refreshBtn = createButton(
        loading ? '加载中...' : '换一批',
        'ba-tf-btn--primary',
        () => {
          currentPage += 1;
          applyCurrentMode();
        }
      );
      refreshBtn.disabled = loading;
      actions.appendChild(refreshBtn);

      actions.appendChild(
        createButton('恢复原生首页', '', () => {
          temporarilyNative = true;
          applyCurrentMode();
        })
      );
    } else if (activeRule) {
      actions.appendChild(
        createButton(`切换回 ${getRuleDisplayLabel(activeRule)}`, 'ba-tf-btn--primary', () => {
          temporarilyNative = false;
          applyCurrentMode();
        })
      );
    }

    actions.appendChild(
      createButton('规则设置', '', () => {
        notifyRuntime(MSG.CORE.OPEN_OPTIONS, { section: 'timeFeed' });
      })
    );

    banner.appendChild(left);
    banner.appendChild(actions);
    root.appendChild(banner);
  }

  function renderVideoGrid(root, videos) {
    if (!videos || videos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ba-tf-state-box';
      empty.textContent = '暂无匹配到视频，请尝试点击「换一批」或在规则设置中调整关键词/分区。';
      root.appendChild(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'ba-tf-grid';

    for (const video of videos) {
      const card = document.createElement('a');
      card.className = 'ba-tf-card';
      card.href = video.url;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';

      const coverWrap = document.createElement('div');
      coverWrap.className = 'ba-tf-cover-wrap';

      const img = document.createElement('img');
      img.className = 'ba-tf-cover';
      img.src = video.pic;
      img.alt = video.title;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      coverWrap.appendChild(img);

      if (video.isLive) {
        const livePill = document.createElement('span');
        livePill.className =
          video.liveStatus === 2
            ? 'ba-tf-live-pill ba-tf-live-pill--round'
            : 'ba-tf-live-pill';
        livePill.textContent = video.liveStatus === 2 ? '轮播中' : '直播中';
        coverWrap.appendChild(livePill);
      } else if (video.isSubscribedUp) {
        const upPill = document.createElement('span');
        upPill.className = 'ba-tf-up-pill';
        upPill.textContent = '✨ 关注UP最新';
        coverWrap.appendChild(upPill);
      }

      if (video.duration) {
        const dur = document.createElement('span');
        dur.className = 'ba-tf-duration';
        dur.textContent = video.duration;
        coverWrap.appendChild(dur);
      }

      const title = document.createElement('div');
      title.className = 'ba-tf-title';
      title.title = video.title;
      title.textContent = video.title;

      const info = document.createElement('div');
      info.className = 'ba-tf-info';

      const author = document.createElement('span');
      author.className = 'ba-tf-author';
      const relTime = video.pubdate ? formatRelativePubdate(video.pubdate) : '';
      author.textContent =
        video.isSubscribedUp && relTime ? `${video.author} · ${relTime}` : video.author;

      const play = document.createElement('span');
      play.className = 'ba-tf-play';
      play.textContent = video.isLive
        ? `${formatPlayCount(video.play)}人气`
        : `${formatPlayCount(video.play)}播放`;

      info.appendChild(author);
      info.appendChild(play);

      card.appendChild(coverWrap);
      card.appendChild(title);
      card.appendChild(info);
      grid.appendChild(card);
    }

    root.appendChild(grid);
  }

  async function applyCurrentMode() {
    if (!mounted) return;
    const gen = ++renderGeneration;

    const feedContainer = await waitForFeedContainer();
    if (!mounted || gen !== renderGeneration || !feedContainer) return;

    const root = ensureRootContainer(feedContainer);
    const rawSettings = await getModuleSettings('timeFeed', DEFAULT_TIME_FEED_SETTINGS);
    const settings = normalizeTimeFeedSettings(rawSettings);
    if (!mounted || gen !== renderGeneration) return;

    const matchedRule = matchActiveRule(
      settings.rules,
      new Date(),
      settings.overrideRuleId,
      settings.fallbackRule
    );

    const shouldShowCustom = Boolean(matchedRule) && !temporarilyNative;

    if (!shouldShowCustom) {
      feedContainer.classList.remove(HIDDEN_NATIVE_CLASS);
      root.replaceChildren();
      if (matchedRule) {
        renderBanner(root, matchedRule, { isNative: true });
      }
      return;
    }

    feedContainer.classList.add(HIDDEN_NATIVE_CLASS);
    root.replaceChildren();
    renderBanner(root, matchedRule, { isNative: false, loading: true });

    const loadingBox = document.createElement('div');
    loadingBox.className = 'ba-tf-state-box';
    loadingBox.textContent = `正在根据「${matchedRule.name}」为你挑选首页内容...`;
    root.appendChild(loadingBox);

    const response = await sendRuntimeMessage(MSG.TIME_FEED.FETCH_BY_RULE, {
      rule: matchedRule,
      page: currentPage,
      limit: 25,
    });

    if (!mounted || gen !== renderGeneration) return;

    root.replaceChildren();
    if (!response?.ok) {
      renderBanner(root, matchedRule, { isNative: false, loading: false, count: 0 });
      const errBox = document.createElement('div');
      errBox.className = 'ba-tf-state-box';
      errBox.textContent = `获取视频失败：${response?.error || '请检查网络或登录状态后重试'}`;
      root.appendChild(errBox);
      return;
    }

    const videos = response.videos || [];
    const liveCount = videos.filter((v) => v?.isLive).length;
    const upCount = videos.filter((v) => v?.isSubscribedUp).length;
    renderBanner(root, matchedRule, {
      isNative: false,
      loading: false,
      count: videos.length,
      liveCount,
      upCount,
    });
    renderVideoGrid(root, videos);
  }

  return {
    id: 'timeFeed',

    matches(url) {
      return url.hostname === 'www.bilibili.com' && url.pathname === '/';
    },

    mount() {
      if (mounted) return;
      mounted = true;
      currentPage = 1;
      temporarilyNative = false;

      messageListener = (msg) => {
        if (!mounted || !msg?.type) return;
        if (msg.type === MSG.TIME_FEED.APPLY_MODE_UPDATE) {
          temporarilyNative = false;
          currentPage = 1;
          applyCurrentMode();
        } else if (msg.type === MSG.TIME_FEED.REFRESH_FEED) {
          temporarilyNative = false;
          currentPage += 1;
          applyCurrentMode();
        }
      };

      chrome.runtime.onMessage.addListener(messageListener);
      applyCurrentMode();
    },

    onUrlChange() {
      if (!mounted) return;
      applyCurrentMode();
    },

    onSettingsChange() {
      if (!mounted) return;
      temporarilyNative = false;
      currentPage = 1;
      applyCurrentMode();
    },

    unmount() {
      if (!mounted) return;
      mounted = false;
      renderGeneration += 1;

      if (messageListener) {
        chrome.runtime.onMessage.removeListener(messageListener);
        messageListener = null;
      }

      const feedContainer = findFeedContainer();
      if (feedContainer) {
        feedContainer.classList.remove(HIDDEN_NATIVE_CLASS);
      }

      const root = document.getElementById(ROOT_ID);
      if (root) {
        root.remove();
      }
    },
  };
}
