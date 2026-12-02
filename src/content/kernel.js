import { getCoreSettings, subscribeStorageChanges } from '../core/storage.js';
import { CONTENT_MODULE_FACTORIES } from '../modules/contentRegistry.js';
import { MODULE_METAS } from '../modules/registry.js';

/**
 * Content Script Microkernel:
 * Manages module lifecycles (`mount`, `onUrlChange`, `onSettingsChange`, `unmount`)
 * dynamically across SPA URL transitions and live module enable/disable toggles.
 */
export async function bootContentKernel() {
  const controllers = CONTENT_MODULE_FACTORIES.map((factory) => factory());
  const mountedIds = new Set();
  let lastHref = location.href;

  async function reconcile({ reason = 'init', changedModules = new Set() } = {}) {
    let currentUrl;
    try {
      currentUrl = new URL(location.href);
    } catch {
      return;
    }

    const core = await getCoreSettings(MODULE_METAS);

    for (const mod of controllers) {
      const enabled = core.enabledModules[mod.id] !== false;
      const matched = enabled && mod.matches(currentUrl);
      const isMounted = mountedIds.has(mod.id);

      if (matched && !isMounted) {
        mountedIds.add(mod.id);
        try {
          mod.mount();
        } catch (err) {
          console.error(`[BiliAssistant] Error mounting module "${mod.id}":`, err);
        }
      } else if (!matched && isMounted) {
        mountedIds.delete(mod.id);
        try {
          mod.unmount();
        } catch (err) {
          console.error(`[BiliAssistant] Error unmounting module "${mod.id}":`, err);
        }
      } else if (matched && isMounted) {
        if (reason === 'url') {
          mod.onUrlChange?.(currentUrl);
        } else if (reason === 'settings' && changedModules.has(mod.id)) {
          mod.onSettingsChange?.();
        }
      }
    }
  }

  // Initial mount check
  await reconcile({ reason: 'init' });

  // React to live storage updates (module toggles or module config changes)
  subscribeStorageChanges(({ coreChanged, changedModules }) => {
    reconcile({
      reason: coreChanged && changedModules.size === 0 ? 'core' : 'settings',
      changedModules,
    });
  });

  // React to Bilibili SPA navigation
  window.addEventListener('popstate', () => {
    lastHref = location.href;
    reconcile({ reason: 'url' });
  });

  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      reconcile({ reason: 'url' });
    }
  }, 700);
}
