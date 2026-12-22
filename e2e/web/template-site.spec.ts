// SPDX-License-Identifier: Apache-2.0
// Templates load as files (docs/spec/architecture.md, Templates). With
// GLADOFFICE_TEST_TEMPLATES_URL (a build with GLADOFFICE_TEMPLATES_URL) they come from the
// template site, a same-site subdomain in production. Locally the main site runs on
// 4174 and the template site on 4175, different origins on an IP host; the sites send
// CORP cross-origin, so pictures load there with CORS or without. Without it they come from the
// main site's own templates/ folder. With
// GLADOFFICE_TEST_IMAGES_URL (a build with GLADOFFICE_IMAGES_URL) the pictures come from
// the picture site (docs/spec/architecture.md, Pictures site), another origin of the same
// site in production; without it from the template files' img/ folder. Several picture
// sites are listed in order, comma-separated, as GLADOFFICE_IMAGES_URL lists them.
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { TEMPLATE_FOLDER, templateShardFile } from '@gladoffice/templates/shards'
import { decodeSummary } from '@gladoffice/templates/summary-core'
import { fallbackFileApis, goOffline, repoRoot, useTemplate } from './helpers'

const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
let site = templateSite
const pictureSites = process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',').map((url) => url.trim())
const pictureSite = pictureSites?.[0]
let pictureBase = pictureSite
/** every site a picture may come from: the picture sites, else the template site's img/ */
const pictureBases = () => pictureSites ?? [pictureBase!]
test.skip(
  !!process.env.GLADOFFICE_TEST_DEV && !templateSite,
  'The dev server reads templates from the package, not as files',
)

const templates = resolve(repoRoot, 'packages/templates')
const firstId = decodeSummary(
  JSON.parse(readFileSync(resolve(templates, 'src/index.json'), 'utf8')),
)[0]!.id
const firstPicture = readdirSync(resolve(templates, 'assets/img')).find(
  (name) => /^[^.].*\.(webp|svg|png|jpg)$/.test(name) && !/^img[1-9]\d*-/.test(name),
)!
// a style picture of the image library, which has a thumbnail (IMAGES.md, Style pictures)
const styleThumb = readdirSync(resolve(templates, 'assets/img/thumb')).sort()[0]!

/** Console messages that mean a cross-origin load was refused (CORS, CORP/COEP, CSP). */
function watchRefusals(page: Page): string[] {
  const refusals: string[] = []
  const check = (message: ConsoleMessage) => {
    const text = message.text()
    // the Trusted Types policy is report-only (architecture.md): the browser's note that it
    // has nowhere to report is no refusal
    if (/report-only/i.test(text)) return
    if (/CORS|Cross-Origin|Content Security Policy|Content-Security-Policy/i.test(text))
      refusals.push(text)
  }
  // the page's console events include its editor frames'
  page.on('console', check)
  return refusals
}

async function designReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

async function openFromGallery(page: Page, category: string, index = 0) {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: category, exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').nth(index),
  )
  return designReady(page)
}

/** Every picture on the canvas loaded, and each one is document data, not a URL. */
async function picturesInlined(frame: Awaited<ReturnType<typeof designReady>>) {
  // the canvas only: the editor's template library previews by URL
  const images = frame.locator('.artboard-page-shell img')
  await expect
    .poll(async () =>
      images.evaluateAll((all) =>
        all.every(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
        ),
      ),
    )
    .toBe(true)
  const sources = await images.evaluateAll((all) =>
    all.map((img) => (img as HTMLImageElement).currentSrc || (img as HTMLImageElement).src),
  )
  expect(sources.filter((src) => /^https?:/.test(src))).toEqual([])
  return sources.length
}

async function serviceWorkerInControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        }),
      )
  })
}

test.beforeEach(async ({ page, baseURL }) => {
  site = templateSite ?? new URL('templates/', `${baseURL!.replace(/\/*$/, '')}/`).href
  pictureBase = pictureSite ?? new URL('img/', site).href
  await fallbackFileApis(page)
})

test('the template site serves templates and pictures to the main site', async ({ request }) => {
  test.skip(
    !templateSite,
    'Needs GLADOFFICE_TEST_TEMPLATES_URL (a build with GLADOFFICE_TEMPLATES_URL)',
  )
  const shard = templateShardFile(firstId)
  const paths = pictureSite ? [shard] : [shard, `img/${firstPicture}`]
  for (const path of paths) {
    const response = await request.get(new URL(path, site).href)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['access-control-allow-origin']).toBe('*')
    expect(response.headers()['cross-origin-resource-policy']).toBe('cross-origin')
  }
  const csp = (await request.get('/')).headers()['content-security-policy']
  // with a picture site the template site holds no template picture; it stays an image source
  // for the model library's and the SVG samples' thumbnails (config/asset-sites.ts)
  if (pictureSite) {
    expect((await request.get(new URL(`img/${firstPicture}`, site).href)).status()).toBe(404)
    expect(csp).toContain(`img-src 'self' data: blob: ${new URL(site!).origin}`)
  } else expect(csp).toContain(`img-src 'self' data: blob: ${new URL(site!).origin}`)
})

test('the picture site serves pictures to the main site', async ({ request }) => {
  test.skip(!pictureSite, 'Needs GLADOFFICE_TEST_IMAGES_URL (a build with GLADOFFICE_IMAGES_URL)')
  const response = await request.get(new URL(encodeURIComponent(firstPicture), pictureBase).href)
  expect(response.status()).toBe(200)
  expect(response.headers()['access-control-allow-origin']).toBe('*')
  expect(response.headers()['cross-origin-resource-policy']).toBe('cross-origin')
  expect(response.headers()['cache-control']).toBe('no-cache')
  const csp = (await request.get('/')).headers()['content-security-policy']
  const origin = new URL(pictureBase!).origin
  expect(csp).toMatch(new RegExp(`img-src [^;]*${origin}`))
  expect(csp).toMatch(new RegExp(`connect-src [^;]*${origin}`))
})

test('pictures of a further picture site come from that site', async ({ page, request }) => {
  test.skip(
    (pictureSites?.length ?? 0) < 2,
    'Needs two picture sites in GLADOFFICE_TEST_IMAGES_URL (a build with two in GLADOFFICE_IMAGES_URL)',
  )
  const second = pictureSites![1]!
  // a picture named for site 1 is served there, with the picture-site headers, and not on site 0
  const name = readdirSync(resolve(templates, 'assets/img')).find((n) => n.startsWith('img1-'))!
  const response = await request.get(new URL(encodeURIComponent(name), second).href)
  expect(response.status()).toBe(200)
  expect(response.headers()['access-control-allow-origin']).toBe('*')
  expect(response.headers()['cross-origin-resource-policy']).toBe('cross-origin')
  expect((await request.get(new URL(encodeURIComponent(name), pictureSite).href)).status()).toBe(
    404,
  )
  const csp = (await request.get('/')).headers()['content-security-policy']
  const origin = new URL(second).origin
  expect(csp).toMatch(new RegExp(`img-src [^;]*${origin}`))
  expect(csp).toMatch(new RegExp(`connect-src [^;]*${origin}`))
  // a presentation that uses site-1 pictures, found by its name (one no other template
  // has), opens with them, read from site 1
  const read = (file: string) =>
    JSON.parse(readFileSync(resolve(templates, 'templates', file), 'utf8')) as {
      name: string
      category: string
    }
  const files = readdirSync(resolve(templates, 'templates')).filter((f) => f.endsWith('.json'))
  const nameCount = new Map<string, number>()
  for (const file of files) {
    const { name } = read(file)
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1)
  }
  const file = files.find(
    (f) =>
      f.startsWith('presentation-') &&
      readFileSync(resolve(templates, 'templates', f), 'utf8').includes('"asset:img1-') &&
      nameCount.get(read(f).name) === 1,
  )!
  const title = read(file).name
  const refusals = watchRefusals(page)
  const fromSecond: string[] = []
  page.on('requestfinished', (r) => {
    if (r.url().startsWith(second)) fromSecond.push(r.url())
  })
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Presentation', exact: true })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await gallery.getByPlaceholder('Search by name, tag or style').fill(title)
  // the name is unique: wait for the search to settle on its card before opening it
  const card = gallery.getByTestId('template-card')
  await expect(card).toHaveCount(1, { timeout: 30_000 })
  await useTemplate(card, { timeout: 30_000 })
  expect(await picturesInlined(await designReady(page))).toBeGreaterThan(0)
  expect(fromSecond.some((url) => url.includes('/img1-'))).toBe(true)
  expect(refusals).toEqual([])
})

test('style pictures and their thumbnails are served beside the template pictures', async ({
  request,
}) => {
  for (const path of [styleThumb, `thumb/${styleThumb}`]) {
    const response = await request.get(new URL(path, pictureBase).href)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['content-type'], path).toBe('image/webp')
    expect((await response.body()).subarray(8, 12).toString('ascii'), path).toBe('WEBP')
    if (pictureSite || templateSite)
      expect(response.headers()['access-control-allow-origin'], path).toBe('*')
  }
})

test('the gallery style picker loads thumbnails and guide pictures', async ({ page }) => {
  const refusals = watchRefusals(page)
  const failed: string[] = []
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(pictureBase!))
      failed.push(`${request.url()}: ${request.failure()?.errorText}`)
  })
  await page.goto('/')
  // A direct image request can succeed even when the worker-controlled picker fails.
  await serviceWorkerInControl(page)
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /^See all / })
    .click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await gallery.getByRole('button', { name: 'Style', exact: true }).click()
  const picker = gallery.locator('[data-style-picker]')
  const card = picker.locator('[data-style-card]').first()
  await expect(card).toBeVisible()
  const thumbnails = card.locator('img')
  expect(await thumbnails.count()).toBeGreaterThanOrEqual(2)
  for (const thumbnail of await thumbnails.all()) {
    expect(await thumbnail.getAttribute('src')).toContain(`${pictureBase}thumb/`)
    await expect
      .poll(() => thumbnail.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  }
  await picker.getByRole('button', { name: 'Not sure?', exact: true }).click()
  const guide = picker.locator('[data-style-round] img')
  await expect(guide).toHaveCount(2)
  for (const picture of await guide.all())
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  expect(failed).toEqual([])
  expect(refusals).toEqual([])
})

test('gallery previews and opened templates load their pictures from the picture site', async ({
  page,
}) => {
  const refusals = watchRefusals(page)
  const fromSite: string[] = []
  const fromPictures: string[] = []
  page.on('requestfinished', (request) => {
    if (request.url().startsWith(site!)) fromSite.push(request.url())
    if (pictureBases().some((base) => request.url().startsWith(base)))
      fromPictures.push(request.url())
  })
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Website', exact: true })
    .click()
  // gallery previews show pictures straight from the picture sites (the newest templates'
  // pictures are on a further site, img1)
  const previews = page.getByRole('dialog', { name: 'Template library' }).locator(
    pictureBases()
      .map((base) => `img[src^="${base}"]`)
      .join(', '),
  )
  await expect.poll(() => previews.count(), { timeout: 30_000 }).toBeGreaterThan(0)
  await expect
    .poll(() =>
      previews.evaluateAll((all) =>
        all.every(
          (img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
        ),
      ),
    )
    .toBe(true)
  let pictures = 0
  for (const category of ['Presentation', 'Website', 'Mobile App', 'Poster']) {
    await page.goto('/')
    pictures += await picturesInlined(await openFromGallery(page, category))
  }
  expect(pictures).toBeGreaterThan(0)
  expect(fromSite.some((url) => url.endsWith('.json'))).toBe(true)
  // opening a template reads its pictures' bytes from the picture site too
  expect(fromPictures.length).toBeGreaterThan(0)
  if (pictureSite) expect(fromSite.some((url) => url.includes('/img/'))).toBe(false)
  expect(refusals).toEqual([])
})

test('a deck from the template site exports to PowerPoint with its pictures', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const frame = await openFromGallery(page, 'Presentation')
  const pictures = await picturesInlined(frame)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const { unzipSync } = await import('fflate')
  const names = Object.keys(unzipSync(new Uint8Array(await readFile(path))))
  if (pictures > 0) expect(names.some((n) => n.startsWith('ppt/media/'))).toBe(true)
})

test('a template opened once opens again offline', async ({ page, context, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'Offline navigation is not emulable in Playwright WebKit (webkitCannotEmulateOffline).',
  )
  await page.goto('/')
  await serviceWorkerInControl(page)
  await openFromGallery(page, 'Website')
  const title = await page.locator('.tab[aria-selected="true"] .tab-title').textContent()
  // the worker keeps what it fetched from the template and picture sites
  await expect
    .poll(() =>
      page.evaluate(
        // a template's pictures may all be on a further picture site
        async ([origin, pictureOrigins]) => {
          const cache = await caches.open('gladoffice-templates')
          const urls = (await cache.keys()).map((request) => request.url)
          return (
            urls.some((url) => url.startsWith(origin!) && url.endsWith('.json')) &&
            urls.some((url) => pictureOrigins.some((base) => url.startsWith(base)))
          )
        },
        [site, pictureBases()] as const,
      ),
    )
    .toBe(true)
  if (!(await goOffline(page, context, browserName))) return
  // Home, not the open tab's route: a reload there would reactivate the tab once the
  // session is restored, hiding Home while the gallery opens
  await page.goto('/')
  if (browserName === 'chromium') {
    await context.setOffline(false)
    await context.setOffline(true)
  }
  const frame = await openFromGallery(page, 'Website')
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(title!)
  await picturesInlined(frame)
})

test.describe('without the service worker', () => {
  test.use({ serviceWorkers: 'block' })

  test('a template missing from the template site says it could not open', async ({ page }) => {
    await page.route(`${site}${TEMPLATE_FOLDER}*.json`, (route) =>
      route.fulfill({ status: 404, body: '' }),
    )
    await page.goto('/')
    await page
      .locator('.templates-section')
      .getByRole('link', { name: 'Presentation', exact: true })
      .click()
    await useTemplate(
      page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').first(),
    )
    await expect(page.locator('.editor-error')).toBeVisible({ timeout: 30_000 })
  })
})
