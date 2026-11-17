// SPDX-License-Identifier: Apache-2.0
// The UI sweep (docs/testing/ui-sweep.md): `bun run sweep:ui`. Its own config, so the E2E
// runs (e2e/web/playwright.config.ts, testDir e2e/web) never pick it up. One browser per run
// (GLADOFFICE_SWEEP_PROJECT, Chromium by default), one worker, long timeouts.
import { defineConfig, devices } from '@playwright/test'

const browsers = {
  chromium: {
    ...devices['Desktop Chrome'],
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
}
const project = (process.env.GLADOFFICE_SWEEP_PROJECT ?? 'chromium') as keyof typeof browsers
if (!browsers[project]) throw new Error(`GLADOFFICE_SWEEP_PROJECT: no browser ${project}`)

export default defineConfig({
  testDir: '.',
  testMatch: 'sweep.spec.ts',
  outputDir: '../../test-results/sweep',
  globalTeardown: './teardown.ts',
  // each kind sets its own timeout from GLADOFFICE_SWEEP_KIND_MINUTES
  timeout: 10 * 60_000,
  // the first open of an editor on a cold dev server takes a while
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4174' },
  projects: [{ name: project, use: browsers[project] }],
})
