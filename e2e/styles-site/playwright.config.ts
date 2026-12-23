// SPDX-License-Identifier: Apache-2.0
// The style site (docs/spec/styles-site.md), built into dist-styles/ and served on port 4263
// as Cloudflare Pages serves it, the pages under /styles/ as on the main site.
import { defineConfig, devices } from '@playwright/test'
import { installCpuThrottle } from '../web/cpu-throttle'

const port = 4263
installCpuThrottle()

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  // the Help site has its own build and server (help.config.ts)
  testIgnore: '**/help.spec.ts',
  outputDir: '../../test-results/styles-site',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Firefox on GitHub once never reported a page's load though every file had arrived
  // (2026-12-23); the report still names a test that needed its second try
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.GLADOFFICE_STYLES_TEST_URL ?? `http://127.0.0.1:${port}`,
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
        // the style pages are served with COOP and no COEP, a first navigation Playwright's
        // Firefox loses (docs/testing/e2e.md, Firefox under Playwright; help.config.ts)
        launchOptions: {
          firefoxUserPrefs: {
            'browser.tabs.remote.useCrossOriginOpenerPolicy': false,
            // full screen would take headless Firefox's own 1366 × 768 screen whatever the
            // viewport; kept inside the viewport, as in Chromium (docs/testing/e2e.md)
            'full-screen-api.ignore-widgets': true,
          },
        },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.GLADOFFICE_STYLES_TEST_URL
    ? undefined
    : {
        command: `node ../../tools/serve-static.mjs ../../dist-styles ${port} --pages`,
        url: `http://127.0.0.1:${port}/styles/`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
})
