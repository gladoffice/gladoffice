// SPDX-License-Identifier: Apache-2.0
import { defineConfig, devices } from '@playwright/test'
import { ignoredSpecs } from './ci-specs'
import { installCpuThrottle } from './cpu-throttle'
import { QUARANTINED, quarantineGrep } from './quarantine'

// Tests own port 4174; 4173 is the developer's own server (AGENTS.md).
const port = 4174
// GLADOFFICE_E2E_CPU_THROTTLE; every worker loads this config, so it reaches every test
installCpuThrottle()
// web.yml's quarantine job runs the quarantined tests alone; the push set's shards skip them
const quarantine = process.env.GLADOFFICE_E2E_QUARANTINE === '1'
// Playwright's desktop devices say Windows on every host, while navigator.platform and the
// keys a test presses are the host's own: on a Mac the app showed and took Ctrl keys where
// the tests pressed ⌘ (docs/testing/e2e.md, Chromium and Firefox on macOS)
const desktop = (name: 'Desktop Chrome' | 'Desktop Firefox') => ({
  ...devices[name],
  ...(process.platform === 'darwin' && {
    userAgent: devices[name].userAgent.replace(
      'Windows NT 10.0; Win64; x64',
      'Macintosh; Intel Mac OS X 10_15_7',
    ),
  }),
})

export default defineConfig({
  testDir: '.',
  testMatch: quarantine ? QUARANTINED.map((entry) => `**/${entry.spec}`) : '**/*.spec.ts',
  // CI's push and nightly runs leave some specs to other jobs (ci-specs.ts)
  testIgnore: ignoredSpecs(process.env.GLADOFFICE_E2E_SET),
  ...(quarantineGrep() &&
    (quarantine
      ? { grep: quarantineGrep() }
      : process.env.GLADOFFICE_E2E_SET === 'push'
        ? { grepInvert: quarantineGrep() }
        : {})),
  outputDir: '../../test-results/web',
  // visual-diff.spec.ts's baselines: kept out of git, recorded with --update-snapshots
  snapshotPathTemplate: `${process.env.GLADOFFICE_VISUAL_BASELINES ?? '{testDir}/visual-baselines'}/{projectName}/{arg}{ext}`,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  // one retry on CI shows which tests are flaky; none locally
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { outputFolder: '../../playwright-report/web', open: 'never' }]],
  use: {
    baseURL: process.env.GLADOFFICE_TEST_URL ?? `http://127.0.0.1:${port}`,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...desktop('Desktop Chrome'),
        // Without snapshots the trace records no network: Chrome Headless Shell 151 (revision
        // 1234) crashes when the recorder asks for the body of a request of a service worker
        // that is gone (Chromium change 8582503, Playwright issue 43374), which a test that
        // closes while the app's service worker installs triggers. Drop this once the
        // Playwright browser has that fix (docs/testing/e2e.md, Chromium service-worker crash).
        trace: { mode: 'retain-on-failure', snapshots: false },
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
    {
      name: 'firefox',
      use: {
        ...desktop('Desktop Firefox'),
        // The app asks for persistent storage after its first save (mobile.md, Keep local
        // copies); headless Firefox hangs that prompt, unseen, over the viewport's top left,
        // where it takes the pointer: a right-to-left bar's buttons there lose their hover
        // (docs/testing/e2e.md, Firefox under Playwright). Answer it without a prompt.
        launchOptions: {
          firefoxUserPrefs: {
            'dom.storageManager.prompt.testing': true,
            'dom.storageManager.prompt.testing.allow': false,
            // headless Firefox on a machine without a GPU (GitHub's runners) turns WebGL off,
            // and the 3D viewer says "WebGL is not available"; Chromium draws with SwiftShader
            // there, so Firefox draws in software too (Mesa's llvmpipe, which the CI setup
            // installs: .github/actions/web-setup)
            'webgl.force-enabled': true,
            // Ctrl+wheel zooms the page, and Firefox keeps that zoom per site for every
            // context of the browser: a later test's window opened at 90 % and its clicks
            // landed outside the viewport (present-wheel.spec.ts)
            'browser.zoom.siteSpecific': false,
            // full screen resizes headless Firefox's window to its own screen (1366 × 768),
            // whatever the test's viewport, and Playwright's pictures stay the viewport's size:
            // a presented page measured at 1440 × 900 was laid out at 1366 × 768
            // (web-present.spec.ts). Full screen inside the window, as headless Chromium does.
            'full-screen-api.ignore-widgets': true,
          },
        },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.GLADOFFICE_TEST_URL
    ? undefined
    : {
        command: `bunx vite ${process.env.GLADOFFICE_TEST_DEV ? '' : 'preview '}--config ../../apps/web/vite.config.ts --port ${port} --strictPort`,
        url: `http://127.0.0.1:${port}`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
})
