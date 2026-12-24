import { defineConfig, devices } from '@playwright/test';

/** Tests run against the production build, so workers, policy and paths are the shipped ones.
    GitHub's machines sometimes draw no WebKit frame for five seconds, and a click waits for frames, so clicks get longer there. */
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['json', { outputFile: '.artifacts/e2e.json' }]],
  use: { baseURL: 'http://localhost:4173/', serviceWorkers: 'block', trace: 'retain-on-failure', viewport: { width: 1280, height: 800 }, actionTimeout: process.env.CI ? 15_000 : 5_000 },
  webServer: { command: 'node node_modules/vite/bin/vite.js preview --port 4173 --strictPort', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } }, testMatch: /journey|small-screens/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } }, testMatch: /journey|small-screens/ },
  ],
});
