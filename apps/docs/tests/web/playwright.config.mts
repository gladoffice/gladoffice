// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: '.',
  testMatch: 'roundtrip.spec.ts',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: { baseURL: 'http://127.0.0.1:4194', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.GLADOFFICE_CHROMIUM_PATH
          ? { launchOptions: { executablePath: process.env.GLADOFFICE_CHROMIUM_PATH } }
          : {}),
      },
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        ...(process.env.GLADOFFICE_FIREFOX_PATH
          ? { launchOptions: { executablePath: process.env.GLADOFFICE_FIREFOX_PATH } }
          : {}),
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    command: 'bunx vite --config apps/docs/tests/web/vite.config.ts',
    url: 'http://127.0.0.1:4194/harness.html',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
