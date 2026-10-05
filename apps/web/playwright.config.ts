import { defineConfig, devices } from '@playwright/test'

const PORT = 5179

// e2e for the web app: Playwright boots a Vite server and drives a real browser.
// Unit/component tests live in src/**.test.tsx (vitest); e2e lives in e2e/**.spec.ts.
export default defineConfig({
  testDir: './e2e',
  // the dev server compiles the editor and the 3k-template gallery on demand
  timeout: 60_000,
  fullyParallel: true,
  // locally one worker: parallel cold-starts of the dev server (compiling the editor and the
  // 3k-template gallery) time out on busy machines
  workers: process.env.CI ? undefined : 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
