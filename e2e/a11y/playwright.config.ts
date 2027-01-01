// SPDX-License-Identifier: Apache-2.0
// The accessibility scan (docs/spec/accessibility.md, Automated scan): `bun run check:a11y`, a
// manual release check (docs/spec/quality.md, Release checks). Its own config, so the E2E runs
// (e2e/web/playwright.config.ts, testDir e2e/web) never pick it up. Chromium, one worker.
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: ['scan.spec.ts', 'parts.spec.ts'],
  outputDir: '../../test-results/a11y',
  timeout: 180_000,
  // an editor's first open on a busy machine takes a while
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4174',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
  ],
})
