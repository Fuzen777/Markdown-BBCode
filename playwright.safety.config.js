// ==> Section 1 - File Safety Tests <==
// Apart from the main suite, which already fills its time limit. Each test has its own page, so they run side by side.
import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config.js';
export default defineConfig({
  ...baseConfig,
  testMatch: '**/file-safety.spec.js',
  testIgnore: [],
  fullyParallel: true,
  // Recording writes one shared file.
  workers: process.env.RECORD_FILE_SAFETY === '1' ? 1 : 4,
  globalTimeout: 140_000,
});
