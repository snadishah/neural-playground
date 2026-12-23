import { defineConfig, devices } from '@playwright/test';

/** Hardware measurements. Run alone on an idle machine; never part of CI. */
export default defineConfig({
  testDir: 'tests/perf',
  outputDir: 'test-results-perf',
  workers: 1,
  timeout: 90_000,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4173/', serviceWorkers: 'block', viewport: { width: 1280, height: 800 } },
  webServer: { command: 'node node_modules/vite/bin/vite.js preview --port 4173 --strictPort', url: 'http://localhost:4173/', reuseExistingServer: true },
});
