// ==> Section 1 - Development File Watching <==
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';
import { fuzenChangelogIcons } from '@fuzen/ui/vite';

async function loadLocalFuzenKit() {
  const appRoot = path.dirname(fileURLToPath(import.meta.url));
  const localPluginPath = path.resolve(appRoot, '../Fuzen-Kit/scripts/vite-local-kit.mjs');
  if (!fs.existsSync(localPluginPath)) return null;
  const mod = await import(/* @vite-ignore */ pathToFileURL(localPluginPath).href);
  return typeof mod.fuzenLocalKit === 'function' ? mod.fuzenLocalKit({ appRoot }) : null;
}

// WebView2 reads woff2; KaTeX's older font formats would only add to the app's size.
const katexWoff2Only = {
  name: 'katex-woff2-only',
  enforce: 'pre',
  transform(code, id) {
    if (id.includes('katex.min.css')) return code.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("[^"]*"\)/g, '');
  },
};

// The lint worker imports the Markdown converter, which would bring a second copy of the drawing code that only a page can use.
const noDrawingInWorkers = {
  name: 'no-drawing-in-workers',
  enforce: 'pre',
  load: id => (/\/src\/(?:mermaid-diagram|math-view)\.js$/.test(id) ? 'export {};' : undefined),
};

export default defineConfig(async () => {
  const localKit = await loadLocalFuzenKit();
  return {
    plugins: [...(localKit ? [localKit] : []), fuzenChangelogIcons({ changelog: './CHANGELOG.md' }), katexWoff2Only],
    resolve: {
      alias: {
        // micromark (inside the markdownlint worker) would otherwise pick the DOM-based entity decoder, which needs `document`.
        'decode-named-character-reference': fileURLToPath(new URL('./node_modules/decode-named-character-reference/index.js', import.meta.url)),
        // markdownlint does not export its config schema; the Settings rule browser lazy-loads it through this alias.
        'markdownlint-config-schema': fileURLToPath(new URL('./node_modules/markdownlint/schema/markdownlint-config-schema.json', import.meta.url)),
      },
    },
    worker: { format: 'es', plugins: () => [noDrawingInWorkers] },
    // Pre-bundle the worker's dependency so the first lint in dev does not trigger a dependency re-optimization reload.
    // The same applies to `markdownlint` (applyFixes for Fix All), the lazy marker chunk's ProseMirror imports, KaTeX, Mermaid and the React windows.
    optimizeDeps: { include: ['markdownlint/sync', 'markdownlint', '@tiptap/pm/state', '@tiptap/pm/view', 'katex', 'mermaid', 'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    server: {
      // Portable WebView2 caches contain locked files and are not frontend inputs.
      watch: { ignored: ['**/release/**', '**/portable-data/**', '**/data/**', '**/test-results/**', '**/src-tauri/target/**'] },
    },
  };
});
