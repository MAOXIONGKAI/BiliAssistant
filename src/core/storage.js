import {
  APP_NAME,
  APP_VERSION,
  CORE_STORAGE_KEY,
  DEFAULT_CORE_SETTINGS,
  MODULE_CACHE_PREFIX,
  MODULE_STORAGE_PREFIX,
  getModuleCacheKey,
  getModuleStorageKey,
} from './constants.js';

/**
 * Fallback in-memory storage adapter for unit testing in Node.js environments
 * where `chrome.storage.local` is not present.
 */
const memoryStore = new Map();
const memoryListeners = new Set();

function getRawLocalArea() {
  if (globalThis.chrome?.storage?.local) {
    return globalThis.chrome.storage.local;
  }
  return {
    async get(keys) {
      if (typeof keys === 'string') {
        return memoryStore.has(keys) ? { [keys]: structuredClone(memoryStore.get(keys)) } : {};
      }
      if (Array.isArray(keys)) {
        const out = {};
        for (const k of keys) {
          if (memoryStore.has(k)) out[k] = structuredClone(memoryStore.get(k));
        }
        return out;
      }
      if (keys === null || keys === undefined) {
        const out = {};
        for (const [k, v] of memoryStore.entries()) {
          out[k] = structuredClone(v);
        }
        return out;
      }
      return {};
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        const oldValue = memoryStore.get(k);
        const cloned = structuredClone(v);
        memoryStore.set(k, cloned);
        changes[k] = { oldValue, newValue: cloned };
      }
      for (const fn of memoryListeners) {
        fn(changes, 'local');
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes = {};
      for (const k of list) {
        if (memoryStore.has(k)) {
          const oldValue = memoryStore.get(k);
          memoryStore.delete(k);
          changes[k] = { oldValue, newValue: undefined };
        }
      }
      if (Object.keys(changes).length > 0) {
        for (const fn of memoryListeners) {
          fn(changes, 'local');
        }
      }
    },
  };
}

/**
 * Reset in-memory test store (used only in Node unit tests).
 */
export function __resetMemoryStoreForTests() {
  memoryStore.clear();
  memoryListeners.clear();
}

/**
 * Get global core settings merged with default module enabled flags.
 */
export async function getCoreSettings(moduleMetas = []) {
  const area = getRawLocalArea();
  const res = await area.get(CORE_STORAGE_KEY);
  const stored = res[CORE_STORAGE_KEY] || {};

  const defaultEnabledMap = {};
  for (const meta of moduleMetas) {
    defaultEnabledMap[meta.id] = meta.defaultEnabled !== false;
  }

  return {
    ...DEFAULT_CORE_SETTINGS,
    ...stored,
    enabledModules: {
      ...defaultEnabledMap,
      ...(stored.enabledModules || {}),
    },
  };
}

/**
 * Patch global core settings.
 */
export async function saveCoreSettings(patch, moduleMetas = []) {
  const area = getRawLocalArea();
  const current = await getCoreSettings(moduleMetas);
  const next = {
    ...current,
    ...patch,
    enabledModules: {
      ...current.enabledModules,
      ...(patch.enabledModules || {}),
    },
  };
  await area.set({ [CORE_STORAGE_KEY]: next });
  return next;
}

/**
 * Check whether a specific module is enabled.
 */
export async function isModuleEnabled(moduleId, moduleMetas = []) {
  const core = await getCoreSettings(moduleMetas);
  if (Object.prototype.hasOwnProperty.call(core.enabledModules, moduleId)) {
    return core.enabledModules[moduleId] !== false;
  }
  const meta = moduleMetas.find((m) => m.id === moduleId);
  return meta ? meta.defaultEnabled !== false : true;
}

/**
 * Enable or disable a specific feature module.
 */
export async function setModuleEnabled(moduleId, enabled, moduleMetas = []) {
  return saveCoreSettings(
    {
      enabledModules: {
        [moduleId]: Boolean(enabled),
      },
    },
    moduleMetas
  );
}

/**
 * Load settings for a specific module merged with its defaults.
 */
export async function getModuleSettings(moduleId, defaultSettings = {}) {
  const area = getRawLocalArea();
  const key = getModuleStorageKey(moduleId);
  const res = await area.get(key);
  return {
    ...structuredClone(defaultSettings),
    ...(res[key] || {}),
  };
}

/**
 * Save settings for a specific module (shallow patch by default, or full replace).
 */
export async function saveModuleSettings(
  moduleId,
  patchOrFull,
  { replace = false, defaultSettings = {} } = {}
) {
  const area = getRawLocalArea();
  const key = getModuleStorageKey(moduleId);
  const next = replace
    ? { ...structuredClone(defaultSettings), ...patchOrFull }
    : { ...(await getModuleSettings(moduleId, defaultSettings)), ...patchOrFull };
  await area.set({ [key]: next });
  return next;
}

/**
 * LRU-bounded module cache helpers (e.g., AI video summaries).
 */
export async function getCacheEntry(moduleId, entryKey) {
  const area = getRawLocalArea();
  const key = getModuleCacheKey(moduleId);
  const res = await area.get(key);
  const cache = res[key] || {};
  return cache[entryKey] || null;
}

export async function setCacheEntry(moduleId, entryKey, entryValue, maxEntries = 40) {
  const area = getRawLocalArea();
  const key = getModuleCacheKey(moduleId);
  const res = await area.get(key);
  const cache = res[key] || {};

  cache[entryKey] = {
    ...entryValue,
    updatedAt: Date.now(),
  };

  const keys = Object.keys(cache);
  if (keys.length > maxEntries) {
    keys.sort((a, b) => (cache[a]?.updatedAt || 0) - (cache[b]?.updatedAt || 0));
    const toDelete = keys.slice(0, keys.length - maxEntries);
    for (const k of toDelete) {
      delete cache[k];
    }
  }

  await area.set({ [key]: cache });
}

export async function getModuleCacheStats(moduleId) {
  const area = getRawLocalArea();
  const key = getModuleCacheKey(moduleId);
  const res = await area.get(key);
  const cache = res[key] || {};
  return {
    count: Object.keys(cache).length,
  };
}

export async function clearModuleCache(moduleId) {
  const area = getRawLocalArea();
  await area.remove(getModuleCacheKey(moduleId));
}

/**
 * Export all BiliAssistant core + module settings (excluding transient caches) as a portable object.
 */
export async function exportAllConfig(moduleMetas = []) {
  const core = await getCoreSettings(moduleMetas);
  const modules = {};
  for (const meta of moduleMetas) {
    modules[meta.id] = await getModuleSettings(meta.id, meta.defaultSettings || {});
  }
  return {
    app: APP_NAME,
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    core,
    modules,
  };
}

/**
 * Import portable configuration object (supports full BiliAssistant config).
 */
export async function importAllConfig(payload, moduleMetas = []) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('无效的配置文件格式');
  }
  if (payload.core && typeof payload.core === 'object') {
    await saveCoreSettings(payload.core, moduleMetas);
  }
  if (payload.modules && typeof payload.modules === 'object') {
    for (const meta of moduleMetas) {
      if (payload.modules[meta.id] && typeof payload.modules[meta.id] === 'object') {
        await saveModuleSettings(meta.id, payload.modules[meta.id], {
          replace: true,
          defaultSettings: meta.defaultSettings || {},
        });
      }
    }
  }
}

/**
 * Subscribe to BiliAssistant storage changes with structured event descriptors.
 * Callback receives `{ coreChanged, changedModules: Set<string>, rawChanges }`.
 * Returns an unsubscribe function.
 */
export function subscribeStorageChanges(callback) {
  const handler = (changes, areaName) => {
    if (areaName !== 'local') return;
    let coreChanged = false;
    const changedModules = new Set();

    for (const key of Object.keys(changes)) {
      if (key === CORE_STORAGE_KEY) {
        coreChanged = true;
      } else if (key.startsWith(MODULE_STORAGE_PREFIX)) {
        changedModules.add(key.slice(MODULE_STORAGE_PREFIX.length));
      } else if (key.startsWith(MODULE_CACHE_PREFIX)) {
        // Ignore cache writes for settings subscribers
      }
    }

    if (coreChanged || changedModules.size > 0) {
      callback({ coreChanged, changedModules, rawChanges: changes });
    }
  };

  if (globalThis.chrome?.storage?.onChanged) {
    globalThis.chrome.storage.onChanged.addListener(handler);
    return () => globalThis.chrome.storage.onChanged.removeListener(handler);
  }

  memoryListeners.add(handler);
  return () => memoryListeners.delete(handler);
}
