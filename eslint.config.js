// ==> Section 1 - JavaScript And TypeScript Checks <==
import javascript from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import typescript from 'typescript-eslint';
export default [
  { ignores: ['dist/**', 'release/**', 'public/vendor/**', 'src-tauri/**', 'test-results/**', 'playwright-report/**'] },
  javascript.configs.recommended,
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  ...[...typescript.configs.recommended, reactHooks.configs.flat.recommended].map(config => ({ ...config, files: ['src/**/*.{ts,tsx}'] })),
];
