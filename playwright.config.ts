import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

// Use Playwright's own Chromium when installed, otherwise the system Chrome (no download needed).
const hasBundledChromium = existsSync(chromium.executablePath());

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    headless: true,
    acceptDownloads: true,
    ...(hasBundledChromium ? {} : { channel: 'chrome' }),
  },
  webServer: {
    // The test runs against the PRODUCTION build, so the strict CSP is in force.
    command: 'npm run build -w @safetrace/web && npm run preview -w @safetrace/web',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
