// SPDX-License-Identifier: Apache-2.0
// An editor's code downloading on a first open shows its progress in the tab's loading
// screen and on the tab itself, and nothing when it comes from a warm cache
// (docs/spec/shell.md, Files → Opening).
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { closeActive, editor, fallbackFileApis } from './helpers'

const panelBar = (page: Page) => page.locator('.editor-panel:not([hidden]) progress')
const valueOf = async (page: Page) =>
  panelBar(page).evaluate((bar) => (bar as HTMLProgressElement).value)

/**
 * Throttle before Home loads (Chromium's DevTools protocol). On a first visit Home in a
 * browser tab never fetches Sheets code before Sheets opens (shell.md, No editor before the
 * first open: the idle preload adds Sheets only once used), so however long a loaded machine
 * keeps the test on Home, opening Sheets still downloads all its files. At 100 KB/s Sheets' opening
 * files (7.5 MB compressed on 2026-11-10) take over a minute, so the bar is there until the test
 * has watched it and calls the returned function, which lets the rest come fast.
 */
async function slowNetwork(page: Page, context: BrowserContext): Promise<() => Promise<void>> {
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  const limit = async (bytesPerSecond: number) => {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 20,
      downloadThroughput: bytesPerSecond,
      uploadThroughput: bytesPerSecond,
    })
  }
  await page.goto('/')
  await expect(page.locator('.create-card.sheets')).toBeVisible()
  await limit(100_000)
  return () => limit(10_000_000)
}

test.describe('a first open over a slow connection', () => {
  // The worker's own requests are not throttled with the page's.
  test.use({ serviceWorkers: 'block' })
  test.beforeEach(async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'network throttling needs the DevTools protocol')
    await fallbackFileApis(page)
  })

  test('a slow first open shows a download bar that advances and is gone at mount', async ({
    page,
    context,
  }) => {
    const speedUp = await slowNetwork(page, context)
    await page.locator('.create-card.sheets').click()
    const bar = panelBar(page)
    await expect(bar).toBeVisible()
    // a native <progress>: its role and range come from the element
    await expect(
      page.getByRole('progressbar', { name: 'Downloading the Spreadsheet editor…' }),
    ).toBeVisible()
    await expect(bar).toHaveAttribute('max', '100')
    await expect(page.locator('.editor-panel:not([hidden]) .editor-download')).toContainText(
      /Downloading the Spreadsheet editor… \d+%$/,
    )
    const first = await valueOf(page)
    await expect.poll(() => valueOf(page)).toBeGreaterThan(first)
    // the tab is busy, and its description carries the share
    const tab = page.locator('.tab[aria-selected="true"]')
    await expect(tab).toHaveAttribute('aria-busy', 'true')
    await expect(tab).toHaveAttribute(
      'title',
      /— Downloading the Spreadsheet editor… \d+% — Spreadsheet$/,
    )
    await speedUp()
    await editor(page, 'sheets')
    await expect(panelBar(page)).toHaveCount(0)
    // each file came over the network once: the editor read the shell's download from
    // the browser's cache
    const transfers = async (scope: { evaluate: Page['evaluate'] }) =>
      scope.evaluate(() =>
        (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
          .filter((entry) => entry.transferSize > 0 && entry.name.includes('/assets/'))
          .map((entry) => entry.name),
      )
    const network = [
      ...(await transfers(page)),
      ...(await transfers(
        page.frames().find((f) => new URL(f.url()).pathname.endsWith('/editor.html'))!,
      )),
    ]
    expect(network.filter((name, index) => network.indexOf(name) !== index)).toEqual([])
    await expect(page.locator('.tab-download')).toHaveCount(0)
    await expect(tab).toHaveAttribute('aria-busy', 'false')
  })

  test("the tab's own download line advances while Home is shown", async ({ page, context }) => {
    const speedUp = await slowNetwork(page, context)
    await page.locator('.create-card.sheets').click()
    await expect(panelBar(page)).toBeVisible()
    const tab = page.locator('.tab.sheets')
    const strip = await page.locator('.tab-strip').boundingBox()
    await page.locator('.brand').click()
    await expect(page.locator('.tab[aria-selected="true"]')).toHaveCount(0)
    const line = tab.locator('.tab-download')
    await expect(line).toBeVisible()
    await expect(line).toHaveAttribute('aria-hidden', 'true')
    const fill = line.locator('.download-fill')
    const share = () =>
      fill.evaluate((element) => parseFloat((element as HTMLElement).style.inlineSize))
    const first = await share()
    await expect.poll(share).toBeGreaterThan(first)
    // the line lies along the tab's bottom edge, from its inline start, and moves nothing
    const [tabBox, lineBox] = [await tab.boundingBox(), await line.boundingBox()]
    expect(Math.round(lineBox!.height)).toBe(2)
    expect(Math.abs(lineBox!.y + lineBox!.height - (tabBox!.y + tabBox!.height))).toBeLessThan(1)
    expect(Math.abs(lineBox!.x - tabBox!.x)).toBeLessThan(1)
    expect(await page.locator('.tab-strip').boundingBox()).toEqual(strip)
    await tab.click()
    await speedUp()
    await editor(page, 'sheets')
    await expect(line).toHaveCount(0)
  })
})

test('an editor opened from a warm cache never shows a download bar', async ({ page }) => {
  test.slow()
  await fallbackFileApis(page)
  // counts every download bar or tab line the page ever inserts
  await page.addInitScript(() => {
    const seen = window as unknown as { downloadBars: number }
    seen.downloadBars = 0
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (
            node instanceof Element &&
            (node.matches('progress, [role="progressbar"], .tab-download') ||
              node.querySelector('progress, [role="progressbar"], .tab-download'))
          )
            seen.downloadBars++
    }).observe(document, { childList: true, subtree: true })
  })
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
  await page.locator('.create-card.sheets').click()
  await editor(page, 'sheets')
  await closeActive(page)
  // a new page: nothing in memory, the editor's files in the browser's caches
  await page.reload()
  await page.locator('.create-card.sheets').click()
  await editor(page, 'sheets')
  expect(
    await page.evaluate(() => (window as unknown as { downloadBars: number }).downloadBars),
  ).toBe(0)
})
