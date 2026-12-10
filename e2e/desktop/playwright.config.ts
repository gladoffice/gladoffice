// SPDX-License-Identifier: Apache-2.0
// The desktop app's specs (docs/spec/desktop-electron.md, Tests): Playwright launches the
// Electron app itself (electron.ts), so there is no server and no browser project.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  outputDir: '../../test-results/desktop',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'electron' }],
})
