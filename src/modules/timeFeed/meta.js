import { DEFAULT_TIME_FEED_SETTINGS } from './timeMatcher.js';

export const timeFeedMeta = {
  id: 'timeFeed',
  name: '分时段自定义首页',
  shortName: '时段首页',
  icon: '🕒',
  description: '根据当前时间与自定义时段规则，在 B 站首页自动呈现早间新闻、饭点下饭视频或指定主题内容。',
  defaultEnabled: true,
  defaultSettings: DEFAULT_TIME_FEED_SETTINGS,
  capabilities: {
    popupCard: true,
    sidePanelTab: true,
    optionsSection: true,
    contentScript: true,
  },
};
