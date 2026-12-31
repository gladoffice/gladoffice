// SPDX-License-Identifier: Apache-2.0
// The accessibility scan of the sites (docs/spec/accessibility.md, The sites): a project for
// each, on the build it is served from. `small` (About, Privacy, Licences, the connector page)
// is in the web build, the others are the style site's, the Help site's and the docs' own.
//   bunx playwright test -c e2e/a11y/sites.config.ts --project=help
import { defineConfig, devices } from '@playwright/test'
import { installCpuThrottle } from '../web/cpu-throttle'

installCpuThrottle()

const SITES = {
  styles: {
    port: 4263,
    url: process.env.GLADOFFICE_STYLES_TEST_URL,
    dir: 'dist-styles',
    home: 'styles/',
  },
  help: { port: 4900, url: process.env.GLADOFFICE_HELP_TEST_URL, dir: 'dist-help', home: 'help' },
  docs: { port: 4910, url: process.env.GLADOFFICE_DOCS_TEST_URL, dir: 'dist-docs', home: 'docs' },
  small: { port: 4174, url: process.env.GLADOFFICE_TEST_URL, dir: 'dist', home: 'about' },
}
type Site = keyof typeof SITES
/** only the chosen projects' folders are served: a job may have built only some */
const chosen = (Object.keys(SITES) as Site[]).filter(
  (site) =>
    !process.argv.some((a) => a.startsWith('--project')) ||
    process.argv.some((a) => a === site || a === `--project=${site}`),
)

export default defineConfig({
  testDir: '.',
  testMatch: 'sites.spec.ts',
  outputDir: '../../test-results/a11y-sites',
  timeout: 300_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  projects: chosen.map((site) => ({
    name: site,
    // every test's name starts with its site
    grep: new RegExp(`${site}, `),
    use: {
      ...devices['Desktop Chrome'],
      baseURL: SITES[site].url ?? `http://127.0.0.1:${SITES[site].port}`,
      launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
    },
  })),
  webServer: chosen
    .filter((site) => !SITES[site].url)
    .map((site) => ({
      command: `node ../../tools/serve-static.mjs ../../${SITES[site].dir} ${SITES[site].port} --pages`,
      url: `http://127.0.0.1:${SITES[site].port}/${SITES[site].home}`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    })),
})
