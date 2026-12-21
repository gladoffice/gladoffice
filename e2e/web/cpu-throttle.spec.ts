// SPDX-License-Identifier: Apache-2.0
// GLADOFFICE_E2E_CPU_THROTTLE reaches every page (cpu-throttle.ts; docs/testing/e2e.md, Slow CPU).
// Skipped without it, so it costs the push tier nothing.
import { expect, test, type BrowserContext, type Frame, type Page } from '@playwright/test'
import { cpuThrottleRate } from './cpu-throttle'

const rate = cpuThrottleRate()

function busyLoop(iterations: number) {
  const start = performance.now()
  let x = 0
  for (let i = 0; i < iterations; i++) x = (x + i * 7) % 1_000_003
  return x >= 0 ? performance.now() - start : 0
}

const ITERATIONS = 10_000_000

// The same loop in this unthrottled Node process is the reference; a ratio within the run,
// not a time against a fixed limit (Timing in tests).
async function slowdown(target: Page | Frame) {
  const browser = await target.evaluate(busyLoop, ITERATIONS)
  return browser / busyLoop(ITERATIONS)
}

// Two sites, so the frame runs in a process of its own (site isolation); nothing leaves the box.
async function serve(context: BrowserContext) {
  await context.route('http://a.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<iframe src="http://b.test/"></iframe>' }),
  )
  await context.route('http://b.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'b' }),
  )
}

test.skip(!rate, 'set GLADOFFICE_E2E_CPU_THROTTLE')
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only')
// Playwright's headless Chromium keeps cross-site frames in the page's process; this flag
// gives them their own, as desktop Chrome does.
test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--site-per-process'],
  },
})

test('the CPU throttle reaches pages, popups, new contexts and out-of-process frames', async ({
  page,
  browser,
}) => {
  const slowed = (rate ?? 1) / 2
  const other = await browser.newContext()
  try {
    for (const context of [page.context(), other]) await serve(context)
    const popupOpens = page.waitForEvent('popup')
    await page.goto('http://a.test/')
    await page.evaluate(() => window.open('http://a.test/popup'))
    const popup = await popupOpens
    const fresh = await other.newPage()
    await fresh.goto('http://a.test/')
    const frame = page.frames().find((candidate) => candidate.url() === 'http://b.test/')
    if (!frame) throw new Error('no b.test frame')
    // only an out-of-process frame gets a session of its own
    await (await page.context().newCDPSession(frame)).detach()
    for (const target of [page, popup, fresh, frame])
      await expect.poll(() => slowdown(target), { timeout: 30_000 }).toBeGreaterThan(slowed)
  } finally {
    await other.close()
  }
})
