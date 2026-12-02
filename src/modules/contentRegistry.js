import { createAiSummaryContentModule } from './aiSummary/content.js';
import { createTimeFeedContentModule } from './timeFeed/content.js';

export const CONTENT_MODULE_FACTORIES = [
  createAiSummaryContentModule,
  createTimeFeedContentModule,
];
