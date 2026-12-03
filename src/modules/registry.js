/**
 * Central Module Metadata Registry.
 *
 * To add a new feature module to BiliAssistant:
 * 1. Create `src/modules/<yourModule>/meta.js` exporting `<yourModule>Meta`.
 * 2. Append `<yourModule>Meta` to `MODULE_METAS` below.
 * 3. Register its background/content handlers in `backgroundRegistry.js` / `contentRegistry.js`,
 *    and (optionally) its settings panel in `src/ui/options/panels/`.
 */

import { aiSummaryMeta } from './aiSummary/meta.js';
import { timeFeedMeta } from './timeFeed/meta.js';
import { watchLaterReminderMeta } from './watchLaterReminder/meta.js';

export const MODULE_METAS = [
  aiSummaryMeta,
  timeFeedMeta,
  watchLaterReminderMeta,
];

export function getModuleMeta(moduleId) {
  return MODULE_METAS.find((m) => m.id === moduleId) || null;
}
