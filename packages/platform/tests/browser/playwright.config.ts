// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  timeout: 30_000,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4192', headless: true, acceptDownloads: true },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
          : {},
      },
    },
    {
      name: 'firefox',
      use: {
        browserName: 'firefox',
        launchOptions: process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH
          ? { executablePath: process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH }
          : {},
      },
    },
    {
      name: 'webkit',
      use: {
        browserName: 'webkit',
        launchOptions: process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH
          ? { executablePath: process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH }
          : {},
      },
    },
  ],
  webServer: {
    command: 'node ../../node_modules/vite/bin/vite.js --config tests/browser/vite.config.ts',
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    url: 'http://127.0.0.1:4192',
    reuseExistingServer: !process.env.CI,
  },
})
