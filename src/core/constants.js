/**
 * Global constants, storage namespace keys, and standardized message types.
 * Naming convention for messages: `<namespace>:<action>`
 */

export const APP_NAME = 'BiliAssistant';
export const APP_VERSION = '1.0.0';

export const CORE_STORAGE_KEY = 'biliAssistant.core';
export const MODULE_STORAGE_PREFIX = 'biliAssistant.module.';
export const MODULE_CACHE_PREFIX = 'biliAssistant.cache.';
export const SIDEPANEL_PORT_NAME = 'biliAssistant.sidepanel';

export function getModuleStorageKey(moduleId) {
  return `${MODULE_STORAGE_PREFIX}${moduleId}`;
}

export function getModuleCacheKey(moduleId) {
  return `${MODULE_CACHE_PREFIX}${moduleId}`;
}

export const DEFAULT_CORE_SETTINGS = {
  // 'popup' opens BiliAssistant Quick Control Popup; 'sidepanel' opens SidePanel directly on icon click
  actionBehavior: 'popup',
  // Global extension UI font & layout scale percentage (80 ~ 160)
  uiScale: 100,
  // Map of { [moduleId]: boolean }, defaults populated from each module's meta.defaultEnabled
  enabledModules: {},
};

export const MSG = {
  CORE: {
    OPEN_SIDE_PANEL: 'core:openSidePanel',
    TOGGLE_SIDE_PANEL: 'core:toggleSidePanel',
    SIDEPANEL_STATE: 'core:sidePanelState',
    OPEN_OPTIONS: 'core:openOptions',
    SYNC_ACTION_BEHAVIOR: 'core:syncActionBehavior',
  },
  TIME_FEED: {
    FETCH_BY_RULE: 'timeFeed:fetchByRule',
    REFRESH_FEED: 'timeFeed:refreshFeed',
    APPLY_MODE_UPDATE: 'timeFeed:applyModeUpdate',
  },
  AI_SUMMARY: {
    VIDEO_DETECTED: 'aiSummary:videoDetected',
    VIDEO_EXTRACT_ERROR: 'aiSummary:videoExtractError',
    GET_TAB_STATE: 'aiSummary:getTabState',
    STATE_UPDATED: 'aiSummary:stateUpdated',
    START_SUMMARY: 'aiSummary:startSummary',
    ASK_FOLLOWUP: 'aiSummary:askFollowup',
    SEEK_VIDEO: 'aiSummary:seekVideo',
    REFRESH_VIDEO_DATA: 'aiSummary:refreshVideoData',
    FAB_STATUS: 'aiSummary:fabStatus',
  },
  WATCH_LATER: {
    CLAIM_VISIT_PROMPT: 'watchLater:claimVisitPrompt',
    GET_SNOOZE_MAP: 'watchLater:getSnoozeMap',
    SNOOZE_VIDEO: 'watchLater:snoozeVideo',
    CLEAR_SNOOZES: 'watchLater:clearSnoozes',
    TRIGGER_NOW: 'watchLater:triggerNow',
  },
};
