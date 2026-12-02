import { MSG } from '../../core/constants.js';
import { fetchFeedForRule } from './feedService.js';

export function registerTimeFeedBackground(router) {
  router.register(MSG.TIME_FEED.FETCH_BY_RULE, async (payload) => {
    const videos = await fetchFeedForRule(payload.rule, payload.page || 1, payload.limit || 25);
    return { ok: true, videos };
  });
}
