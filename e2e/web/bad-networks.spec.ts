// SPDX-License-Identifier: Apache-2.0
// Bad networks (docs/spec/quality.md, Bad networks): a download cut half-way, a
// connection of a few KB/s, and one that keeps dropping. The test plays the host
// (net-host.ts): it serves the production build, and the template, picture and font
// sites when the build has them, on the origins the build was made for, and can slow,
// cut and refuse their responses, the service worker's included.
//
// Needs a production build (`bun run build:web`; with the converter for the converter
// test). Serves the main site on GLADOFFICE_TEST_NET_PORT (default 4194); run with
// GLADOFFICE_TEST_URL pointing there so Playwright starts no preview of its own, and with
// GLADOFFICE_TEST_TEMPLATES_URL, GLADOFFICE_TEST_IMAGES_URL and GLADOFFICE_TEST_FONTS_URL
// when the build has those sites (the test then serves them on those origins).
// The slow and flapping tests use Chromium's DevTools protocol; the rest run anywhere the
// host can be reached.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { closeActive, dropFile, editor, fallbackFileApis, repoRoot, useTemplate } from './helpers'
import { TestNetwork, type SiteRoot } from './net-host'

const port = Number(process.env.GLADOFFICE_TEST_NET_PORT ?? 4194)
const main = `http://127.0.0.1:${port}`
const dist = resolve(process.env.GLADOFFICE_TEST_DIST ?? join(repoRoot, 'dist'))
const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
const pictureSites = process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',').map((url) => url.trim())
const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL

const sites: SiteRoot[] = [{ root: dist, origin: main, main: true }]
if (templateSite) sites.push({ root: join(repoRoot, 'dist-tmpl'), origin: templateSite })
pictureSites?.forEach((origin, n) =>
  sites.push({ root: join(repoRoot, n ? `dist-img${n}` : 'dist-img'), origin }),
)
if (fontSite) sites.push({ root: join(repoRoot, 'dist-font'), origin: fontSite })
const net = new TestNetwork(sites)

/** where the build reads templates, pictures and fonts */
const templateBase = templateSite ?? `${main}/templates/`
const pictureBase = pictureSites?.[0] ?? `${templateBase}img/`
const fontBase = fontSite ?? `${main}/fonts/`

let built = false
try {
  built = !!readFileSync(join(dist, 'editor-preload.json'))
} catch {
  /* no build */
}
test.skip(!built, 'needs a production build')
test.use({ baseURL: main, viewport: { width: 1440, height: 900 } })
test.setTimeout(240_000)

test.beforeAll(async () => net.start())
test.afterAll(async () => net.stop())

test.beforeEach(async ({ page }) => {
  net.up()
  // Idle prefetch would fetch the editors at full speed before a test slows them.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', { value: { saveData: true } }),
  )
  await fallbackFileApis(page)
})

async function controlledShell(page: Page) {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((done) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => done(), {
          once: true,
        }),
      )
  })
}

const failurePanel = (page: Page) => page.locator('.editor-panel:not([hidden]) .editor-error')
/** the shell's warning that the offline cache is full or unavailable */
const cacheWarning = (page: Page) => page.locator('#notices').getByText(/Offline caching/)
const releaseNotice = (page: Page) =>
  page.locator('#notices').getByText('A new version is available. Reload to continue.')

/**
 * Every response the service worker keeps is whole: its body is as long as the file the
 * host serves. Returns the URLs it holds that match `test`.
 */
async function cachedWhole(page: Page, test: (url: string) => boolean): Promise<string[]> {
  const kept = await page.evaluate(async () => {
    const all: { url: string; size: number }[] = []
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        const response = await cache.match(request)
        all.push({ url: request.url, size: (await response!.arrayBuffer()).byteLength })
      }
    }
    return all
  })
  const matching = kept.filter(({ url }) => test(url))
  for (const { url, size } of matching) expect(size, url).toBe(net.size(url))
  return matching.map(({ url }) => url)
}

/** the path of `url` under `base`, or undefined when it is not there */
function below(base: string, url: URL): string | undefined {
  return url.href.startsWith(base) ? url.href.slice(base.length) : undefined
}
const templateFile = (url: URL) => /^[^/]+\.json$/.test(below(templateBase, url) ?? '')
const pictureFile = (url: URL) =>
  [pictureBase, ...(pictureSites?.slice(1) ?? [])].some((base) => below(base, url) !== undefined)
const fontFile = (url: URL) => (below(fontBase, url) ?? '').endsWith('.woff2')
const convertPiece = (url: URL) => /^convert\/.+\.gz$/.test(below(`${main}/`, url) ?? '')
const assetFile = (url: URL) => below(`${main}/`, url)?.startsWith('assets/') === true

async function designReady(page: Page) {
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 60_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

async function openWebsiteTemplate(page: Page) {
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Website', exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'All templates' }).getByTestId('template-card').first(),
  )
}

/** A design whose text uses Lora, opened from a dropped file. */
async function loraDesign(page: Page, name: string) {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = [
    createText({ text: 'Quarterly results', fontFamily: 'Lora', fontSize: 64, x: 80, y: 120 }),
  ]
  await dropFile(page, name, Buffer.from(JSON.stringify(doc)), 'application/vnd.gladoffice+json')
  const frame = await designReady(page)
  await expect(frame.getByText('Quarterly results').first()).toBeVisible()
  return frame
}

/** whether the frame drew Lora in a loaded face */
const loraLoaded = (frame: Awaited<ReturnType<typeof designReady>>) =>
  frame.locator('body').evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].some(
      (face) => face.family.replace(/["']/g, '') === 'Lora' && face.status === 'loaded',
    )
  })

test.describe('a download cut half-way', () => {
  test('an editor download cut mid-way keeps no partial file, says it could not open, and Try again opens it', async ({
    page,
  }) => {
    await controlledShell(page)
    net.slow = [{ test: assetFile, rate: 400_000 }]
    await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
    await expect.poll(() => net.sendingNow(assetFile, 200_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(failure).toContainText('Check your connection')
    // not taken for a new release: the page stays, with its tab
    await page.waitForTimeout(3000)
    await expect(failure).toBeVisible()
    await expect(releaseNotice(page)).toHaveCount(0)
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => url.startsWith(`${main}/assets/`))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
    await expect(failurePanel(page)).toHaveCount(0)
  })

  test('an editor download cut by going offline says to check the connection, and Try again opens it online', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'Offline emulation in Playwright WebKit (offline.spec.ts)')
    await controlledShell(page)
    net.slow = [{ test: assetFile, rate: 400_000 }]
    await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
    await expect.poll(() => net.sendingNow(assetFile, 200_000), { timeout: 60_000 }).toBe(true)
    await context.setOffline(true)
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(failure).toContainText('Check your connection')
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => url.startsWith(`${main}/assets/`))
    net.up()
    await context.setOffline(false)
    await failure.getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
  })

  test('a template download cut mid-way says it could not open, and Try again opens it', async ({
    page,
  }) => {
    await controlledShell(page)
    net.slow = [{ test: templateFile, rate: 2_000 }]
    await openWebsiteTemplate(page)
    await expect.poll(() => net.sendingNow(templateFile, 1_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 60_000 })
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => templateFile(new URL(url)))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await designReady(page)
    await expect(failurePanel(page)).toHaveCount(0)
  })

  test('a font cut mid-download draws in a fallback, keeps no partial file, and loads once the network is back', async ({
    page,
  }) => {
    await controlledShell(page)
    net.slow = [{ test: fontFile, rate: 2_000 }]
    const frame = await loraDesign(page, 'First.glad')
    await expect.poll(() => net.sendingNow(fontFile, 1_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    // the text stays on the page, in a fallback face, and nothing is left loading
    await expect.poll(() => loraLoaded(frame)).toBe(false)
    await expect(frame.getByText('Quarterly results').first()).toBeVisible()
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => fontFile(new URL(url)))
    net.up()
    await closeActive(page)
    await expect.poll(async () => loraLoaded(await loraDesign(page, 'Second.glad'))).toBe(true)
  })

  test('the converter cut mid-download says the file could not open, keeps no partial piece, and Try again converts it', async ({
    page,
  }) => {
    await controlledShell(page)
    const hasConverter = await page.evaluate(async () => (await fetch('convert/manifest.json')).ok)
    test.skip(!hasConverter, 'built without GLADOFFICE_CONVERT_DIR')
    net.slow = [{ test: convertPiece, rate: 2_000_000 }]
    const doc = readFileSync(
      resolve(repoRoot, 'packages/file-parse/tests/fixtures/legacy-sample.doc'),
    )
    await dropFile(page, 'Legacy.doc', doc, 'application/msword')
    await expect.poll(() => net.sendingNow(convertPiece, 3_000_000), { timeout: 60_000 }).toBe(true)
    net.goDown()
    const failure = failurePanel(page)
    await expect(failure).toBeVisible({ timeout: 90_000 })
    await expect(cacheWarning(page)).toHaveCount(0)
    await cachedWhole(page, (url) => convertPiece(new URL(url)))
    net.up()
    await failure.getByRole('button', { name: 'Try again' }).click()
    await expect(
      page
        .frameLocator('iframe[data-editor-kind="docs"]')
        .last()
        .locator('.gladoffice-file-menu-trigger'),
    ).toBeVisible({ timeout: 200_000 })
  })

  test.describe('without the service worker', () => {
    // the template's pictures are not in the worker's cache from the gallery's previews
    test.use({ serviceWorkers: 'block' })

    test('a picture cut mid-download leaves an empty frame and says so; the template opens whole again', async ({
      page,
    }) => {
      await page.goto('/')
      net.slow = [{ test: pictureFile, rate: 3_000 }]
      await openWebsiteTemplate(page)
      await expect.poll(() => net.sendingNow(pictureFile, 1_000), { timeout: 60_000 }).toBe(true)
      // the picture sites only: the editor's own code still loads
      net.goDown(pictureSites ?? [templateBase])
      const frame = await designReady(page)
      await expect(frame.getByText(/Pictures that could not be downloaded: \d+\./)).toBeVisible({
        timeout: 60_000,
      })
      net.up()
      await closeActive(page)
      await openWebsiteTemplate(page)
      const again = await designReady(page)
      await expect(again.getByText(/Pictures that could not be downloaded: \d+\./)).toHaveCount(0)
    })
  })
})

test.describe('slow and flapping connections', () => {
  // the worker's own requests are not throttled with the page's (editor-download.spec.ts)
  test.use({ serviceWorkers: 'block' })
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'network emulation needs the DevTools protocol')
  })

  async function emulate(page: Page, context: BrowserContext) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    return (offline: boolean, downloadThroughput = -1) =>
      cdp.send('Network.emulateNetworkConditions', {
        offline,
        latency: downloadThroughput > 0 ? 300 : 0,
        downloadThroughput,
        uploadThroughput: -1,
      })
  }
  const fill = (page: Page) =>
    page
      .locator('.editor-panel:not([hidden]) .download-fill')
      .evaluate((element) => parseFloat((element as HTMLElement).style.inlineSize))

  test('at a few KB/s the editor download keeps moving past the 15 s limit, then opens', async ({
    page,
    context,
  }) => {
    const network = await emulate(page, context)
    await network(false, 20_000)
    await page.goto('/')
    await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
    await expect(page.locator('.editor-panel:not([hidden]) [role="progressbar"]')).toBeVisible()
    // the editor's files wait behind the page's own, then come in: no failure meanwhile
    await page.waitForTimeout(20_000)
    await expect(failurePanel(page)).toHaveCount(0)
    await expect.poll(() => fill(page), { timeout: 120_000 }).toBeGreaterThan(0)
    const share = await fill(page)
    await expect.poll(() => fill(page), { timeout: 60_000 }).toBeGreaterThan(share)
    await expect(failurePanel(page)).toHaveCount(0)
    await network(false)
    await editor(page, 'sheets')
  })

  test('a flapping connection ends in the editor or in Try again, never an endless spinner', async ({
    page,
    context,
  }) => {
    const network = await emulate(page, context)
    await network(false, 300_000)
    await page.goto('/')
    await page.getByRole('button', { name: 'New Sheet', exact: true }).click()
    for (let flap = 0; flap < 6; flap++) {
      await page.waitForTimeout(2000)
      await network(flap % 2 === 0, 300_000)
    }
    await network(false)
    const mounted = page.locator('.editor-panel:not([hidden]) .editor-loading')
    await expect
      .poll(async () => (await failurePanel(page).count()) > 0 || (await mounted.count()) === 0, {
        timeout: 60_000,
      })
      .toBe(true)
    if (await failurePanel(page).count())
      await failurePanel(page).getByRole('button', { name: 'Try again' }).click()
    await editor(page, 'sheets')
  })
})
