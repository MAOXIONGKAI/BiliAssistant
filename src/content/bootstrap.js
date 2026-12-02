(() => {
  if (window.__biliAssistantBootstrapped) return;
  window.__biliAssistantBootstrapped = true;

  import(chrome.runtime.getURL('src/content/kernel.js'))
    .then(({ bootContentKernel }) => bootContentKernel())
    .catch((err) => {
      console.error('[BiliAssistant] Failed to boot content kernel:', err);
    });
})();
