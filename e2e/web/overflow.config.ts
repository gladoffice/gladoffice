// SPDX-License-Identifier: Apache-2.0
// The overflow walk (docs/testing/overflow.md): run by hand or by .github/workflows/overflow.yml,
// never with the E2E suites, whose configuration takes only *.spec.ts. It needs a dev server
// (GLADOFFICE_TEST_URL): there every dictionary is a file the test can answer for.
import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'overflow.*.walk.ts',
  outputDir: '../../test-results/overflow',
  timeout: 90 * 60_000,
  // a cold dev server compiles an editor on its first open
  expect: { timeout: 120_000 },
  fullyParallel: true,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4351',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
})
