// SPDX-License-Identifier: Apache-2.0
// Templates load as files (docs/spec/architecture.md, Templates). With
// GLADOFFICE_TEST_TEMPLATES_URL (a build with GLADOFFICE_TEMPLATES_URL) they come from the
// template site, a same-site subdomain: locally the main site runs on 4174 and the
// template site on 4175, two origins of one site, as gladoffice.com and tmpl0.gladoffice.com
// are. Without it they come from the main site's own templates/ folder.
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fallbackFileApis, repoRoot } from './helpers'

const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
let site = templateSite
test.skip(
  !!process.env.GLADOFFICE_TEST_DEV && !templateSite,
  'The dev server reads templates from the package, not as files',
)

const templates = resolve(repoRoot, 'packages/templates')
const firstId = (
  JSON.parse(readFileSync(resolve(templates, 'src/index.json'), 'utf8')) as { id: string }[]
)[0]!.id
const firstPicture = readdirSync(resolve(templates, 'assets/img'))[0]!

/** Console messages that mean a cross-origin load was refused (CORS, CORP/COEP, CSP). */
function watchRefusals(page: Page): string[] {
  const refusals: string[] = []
  const check = (message: ConsoleMessage) => {
    if (/CORS|Cross-Origin|Content Security Policy|Content-Security-Policy/i.test(message.text()))
      refusals.push(message.text())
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
    .getByRole('button', { name: category, exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'All templates' })
    .getByTestId('template-card')
    .nth(index)
    .click()
  return designReady(page)
}

/** Every picture on the canvas loaded, and each one is document data, not a URL. */
async function picturesInlined(frame: Awaited<ReturnType<typeof designReady>>) {
  // the canvas only: the editor's own template panel previews by URL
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
  await fallbackFileApis(page)
})

test('the template site serves templates and pictures to the main site', async ({ request }) => {
  test.skip(
    !templateSite,
    'Needs GLADOFFICE_TEST_TEMPLATES_URL (a build with GLADOFFICE_TEMPLATES_URL)',
  )
  for (const path of [`${firstId}.json`, `img/${firstPicture}`]) {
    const response = await request.get(new URL(path, site).href)
    expect(response.status(), path).toBe(200)
    expect(response.headers()['access-control-allow-origin']).toBe('*')
    expect(response.headers()['cross-origin-resource-policy']).toBe('same-site')
  }
  const main = await request.get('/')
  expect(main.headers()['content-security-policy']).toContain(
    `img-src 'self' data: blob: ${new URL(site!).origin}`,
  )
})

test('gallery previews and opened templates load their pictures from the template site', async ({
  page,
}) => {
  const refusals = watchRefusals(page)
  const fromSite: string[] = []
  page.on('requestfinished', (request) => {
    if (request.url().startsWith(site!)) fromSite.push(request.url())
  })
  await page.goto('/')
  await page
    .locator('.templates-section')
    .getByRole('button', { name: 'Website', exact: true })
    .click()
  // gallery previews show pictures straight from the template site
  const previews = page
    .getByRole('dialog', { name: 'All templates' })
    .locator(`img[src^="${site}"]`)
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
  expect(fromSite.some((url) => url.includes('/img/'))).toBe(true)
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
    'Offline navigation is not emulable in Playwright WebKit (see offline.spec.ts).',
  )
  await page.goto('/')
  await serviceWorkerInControl(page)
  await openFromGallery(page, 'Website')
  const title = await page.locator('.tab[aria-selected="true"] .tab-title').textContent()
  // the worker keeps what it fetched from the template site
  await expect
    .poll(() =>
      page.evaluate(async (origin) => {
        const cache = await caches.open('gladoffice-templates')
        const urls = (await cache.keys()).map((request) => request.url)
        return urls.some((url) => url.startsWith(origin) && url.endsWith('.json'))
      }, site!),
    )
    .toBe(true)
  await context.setOffline(true)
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
    await page.route(`${site}*.json`, (route) => route.fulfill({ status: 404, body: '' }))
    await page.goto('/')
    await page
      .locator('.templates-section')
      .getByRole('button', { name: 'Presentation', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: 'All templates' })
      .getByTestId('template-card')
      .first()
      .click()
    await expect(page.locator('.editor-error')).toBeVisible({ timeout: 30_000 })
  })
})
