import { defineConfig } from '@playwright/test';

// D4 writes to hw/test/evidence/*-d4.*; D5 overrides the paths with PW_JSON / PW_JUNIT.
const jsonOut = process.env.PW_JSON ?? '../evidence/results-d4.json';
const junitOut = process.env.PW_JUNIT ?? '../evidence/junit-d4.xml';

export default defineConfig({
  testDir: './tests',
  outputDir: '../.work/test-results',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  fullyParallel: false,
  globalSetup: './global-setup.ts',
  reporter: [
    ['list'],
    ['json', { outputFile: jsonOut }],
    ['junit', { outputFile: junitOut }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:3430',
    viewport: { width: 960, height: 540 },
    video: { mode: 'on', size: { width: 960, height: 540 } },
    trace: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
