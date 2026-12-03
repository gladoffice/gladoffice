// SPDX-License-Identifier: Apache-2.0
// The Help site (docs/spec/help-site.md), built into dist-help/ (with
// `--local-assets`, so the fonts come from the site's own origin) and served on port 4900 as
// Cloudflare Pages serves it.
//   GLADOFFICE_HELP_ALLOW_MISSING=1 node apps/styles-site/scripts/build-help.mjs --local-assets
//   bunx playwright test -c e2e/styles-site/help.config.ts --project=chromium
import { defineConfig, devices } from '@playwright/test'

const port = 4900

export default defineConfig({
  testDir: '.',
  testMatch: '**/help.spec.ts',
  outputDir: '../../test-results/help-site',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.GLADOFFICE_HELP_TEST_URL ?? `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.GLADOFFICE_HELP_TEST_URL
    ? undefined
    : {
        command: `node ../../tools/serve-static.mjs ../../dist-help ${port} --pages`,
        url: `http://127.0.0.1:${port}/help`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
})
