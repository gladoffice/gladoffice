// SPDX-License-Identifier: Apache-2.0
/**
 * The first template search in All (docs/spec/editors/design.md, Templates › search index ›
 * First search in All): its results within a few seconds, on a Fast 4G network too, the same
 * results whatever the network, a failed index file answered from the text, and a query typed
 * again while the first one loads. The limits leave room for a loaded test machine; the
 * targets are measured with `tools/measure-template-search.mjs`.
 */
import { expect, test, type Browser, type Page } from '@playwright/test'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { fallbackFileApis } from './helpers'

/** DevTools' "Fast 4G" preset (its NetworkManager's numbers) */
const FAST_4G = {
  offline: false,
  latency: 60 * 2.75,
  downloadThroughput: (9e6 / 8) * 0.9,
  uploadThroughput: (1.5e6 / 8) * 0.9,
}
/** time from the first key of the query to all its results, with room for a loaded machine */
const LIMIT_MS = 10_000
const LIMIT_FAST_4G_MS = 15_000

const gallery = (page: Page) => page.locator('#template-gallery')
const cardIds = (page: Page) =>
  gallery(page)
    .getByTestId('template-card')
    .evaluateAll((cards) => cards.slice(0, 24).map((card) => card.getAttribute('href')))

/**
 * A fresh gallery at All (no service worker: its own fetches would escape the page's
 * network emulation), slowed to `network` from its first request.
 */
async function openAll(browser: Browser, baseURL: string, network?: typeof FAST_4G) {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  const page = await context.newPage()
  await fallbackFileApis(page)
  if (network)
    await (await context.newCDPSession(page)).send('Network.emulateNetworkConditions', network)
  await page.goto('/#/templates')
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible({
    timeout: 120_000,
  })
  return page
}

/** types `query` key by key and returns the time until all its results show */
async function timeSearch(page: Page, query: string) {
  const search = gallery(page).locator('[data-gallery-search]')
  await search.focus()
  const start = Date.now()
  await page.keyboard.type(query)
  await expect(gallery(page).getByTestId('template-count')).toHaveText(/^[\d,]+ templates?$/, {
    timeout: 60_000,
  })
  const ms = Date.now() - start
  await expect(gallery(page).getByTestId('template-card').first()).toBeVisible()
  return ms
}

test.describe('the first template search in All', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'network emulation is Chromium’s')

  test(
    'the first search in All shows its results within a few seconds, on Fast 4G too',
    {
      tag: '@perf',
    },
    async ({ browser, baseURL }) => {
      test.setTimeout(300_000)
      const local = await openAll(browser, baseURL!)
      const localMs = await timeSearch(local, 'birthday')
      const count = await gallery(local).getByTestId('template-count').textContent()
      const ids = await cardIds(local)
      await local.context().close()

      const slow = await openAll(browser, baseURL!, FAST_4G)
      const slowMs = await timeSearch(slow, 'birthday')
      // the same results, in the same order, whatever the network
      await expect(gallery(slow).getByTestId('template-count')).toHaveText(count!)
      expect(await cardIds(slow)).toEqual(ids)
      await slow.context().close()
      test.info().annotations.push({ type: 'timing', description: `${localMs} / ${slowMs} ms` })
      expectBudget(expect, 'first search, ms', localMs, LIMIT_MS)
      expectBudget(expect, 'first search on Fast 4G, ms', slowMs, LIMIT_FAST_4G_MS)
    },
  )

  test("a category's failed index file is answered from its search text", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000)
    const page = await openAll(browser, baseURL!)
    await timeSearch(page, 'birthday')
    const count = await gallery(page).getByTestId('template-count').textContent()
    const ids = await cardIds(page)
    await page.context().close()

    const failing = await openAll(browser, baseURL!)
    const texts: string[] = []
    failing.on('request', (request) => {
      if (/\/search\/invitation\.json$/.test(request.url())) texts.push(request.url())
    })
    // the failure is served (retro review: the test must not pass without one)
    let failed = 0
    await failing.route('**/search/invitation.idx', (route) => {
      failed++
      return route.fulfill({ status: 503, body: 'Unavailable' })
    })
    await timeSearch(failing, 'birthday')
    await expect(gallery(failing).getByTestId('template-count')).toHaveText(count!)
    expect(await cardIds(failing)).toEqual(ids)
    expect(failed).toBeGreaterThan(0)
    expect(texts).toHaveLength(1)
    await failing.context().close()
  })

  test('a query typed again while the first one loads shows only its own results', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(300_000)
    const page = await openAll(browser, baseURL!, FAST_4G)
    const search = gallery(page).locator('[data-gallery-search]')
    await search.fill('birthday')
    // the index files are still on their way: the search waits for them
    await expect(gallery(page).getByTestId('template-count')).toHaveText('Searching…')
    await search.fill('wedding')
    await expect(gallery(page).getByTestId('template-count')).toHaveText(/^[\d,]+ templates?$/, {
      timeout: 60_000,
    })
    const count = await gallery(page).getByTestId('template-count').textContent()
    const ids = await cardIds(page)
    await search.fill('')
    await search.fill('wedding')
    await expect(gallery(page).getByTestId('template-count')).toHaveText(count!)
    expect(await cardIds(page)).toEqual(ids)
    await page.context().close()
  })
})
