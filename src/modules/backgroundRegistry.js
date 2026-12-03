import { registerAiSummaryBackground } from './aiSummary/background.js';
import { registerTimeFeedBackground } from './timeFeed/background.js';
import { registerWatchLaterBackground } from './watchLaterReminder/background.js';

export const BACKGROUND_MODULE_INSTALLERS = [
  registerAiSummaryBackground,
  registerTimeFeedBackground,
  registerWatchLaterBackground,
];
