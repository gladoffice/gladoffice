// SPDX-License-Identifier: Apache-2.0
// The Help site (docs/spec/help-site.md), built into dist-help/ (with
// `--local-assets`, so the fonts come from the site's own origin) and served on port 4900 as
// Cloudflare Pages serves it.
//   GLADOFFICE_HELP_ALLOW_MISSING=1 node apps/styles-site/scripts/build-help.mjs --local-assets
//   bunx playwright test -c e2e/styles-site/help.config.ts --project=chromium
import { defineConfig, devices } from '@playwright/test'
import { installCpuThrottle } from '../web/cpu-throttle'

const port = 4900
installCpuThrottle()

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
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        // Playwright's Firefox (1.62) loses a new page's first navigation to a page with
        // Cross-Origin-Opener-Policy but no COEP, as the Help pages are served: Firefox switches
        // process, loads the page and fires load, but page.goto never hears of it (any waitUntil)
        // and times out. The app sends COEP too and is not affected. No Help test checks COOP;
        // the headers are checked in apps/styles-site/tests/site-headers.test.ts
        // (docs/testing/e2e.md, Firefox under Playwright).
        launchOptions: {
          firefoxUserPrefs: { 'browser.tabs.remote.useCrossOriginOpenerPolicy': false },
        },
      },
    },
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
