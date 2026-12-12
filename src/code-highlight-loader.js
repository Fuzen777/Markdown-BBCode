// ==> Section 1 - Tiny Lazy Loader For Syntax Highlighting <==
let cachedHighlighter = null;
let loadingPromise = null;
const pendingListeners = new Set();

export function getCodeHighlighter() {
  return cachedHighlighter;
}

export function loadCodeHighlighter(onReady) {
  if (cachedHighlighter) {
    if (typeof onReady === 'function') onReady(cachedHighlighter);
    return Promise.resolve(cachedHighlighter);
  }
  if (typeof onReady === 'function') pendingListeners.add(onReady);
  loadingPromise ??= import('./code-highlight.js')
    .then(module => {
      cachedHighlighter = module;
      for (const listener of pendingListeners) {
        try { listener(module); } catch { /* ignore listener errors */ }
      }
      pendingListeners.clear();
      return module;
    })
    .catch(() => {
      loadingPromise = null;
      return null;
    });
  return loadingPromise;
}
