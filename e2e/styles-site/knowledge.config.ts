// SPDX-License-Identifier: Apache-2.0
// The Knowledge site (docs/spec/knowledge-site.md), built into dist-knowledge/ (with
// `--local-assets`, so the fonts come from the site's own origin) and served on port 4900 as
// Cloudflare Pages serves it.
//   GLADOFFICE_KNOWLEDGE_ALLOW_MISSING=1 node apps/styles-site/scripts/build-knowledge.mjs --local-assets
//   bunx playwright test -c e2e/styles-site/knowledge.config.ts --project=chromium
import { defineConfig, devices } from '@playwright/test'

const port = 4900

export default defineConfig({
  testDir: '.',
  testMatch: '**/knowledge.spec.ts',
  outputDir: '../../test-results/knowledge-site',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.GLADOFFICE_KNOWLEDGE_TEST_URL ?? `http://127.0.0.1:${port}`,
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
  webServer: process.env.GLADOFFICE_KNOWLEDGE_TEST_URL
    ? undefined
    : {
        command: `node ../../tools/serve-static.mjs ../../dist-knowledge ${port} --pages`,
        url: `http://127.0.0.1:${port}/knowledge`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
})
