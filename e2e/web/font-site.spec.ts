// SPDX-License-Identifier: Apache-2.0
// GladOffice fonts load as files (docs/spec/architecture.md, Fonts site). With
// GLADOFFICE_TEST_FONTS_URL (a build with GLADOFFICE_FONTS_URL) they come from the font
// site, a same-site subdomain: locally the main site and the font site are two ports of
// 127.0.0.1, as gladoffice.com and font0.gladoffice.com are. Without it they come from the
// main site's own fonts/ folder.
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'
import { dropFile, fallbackFileApis, goOffline, repoRoot } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL
let site = fontSite
test.skip(
  !!process.env.GLADOFFICE_TEST_DEV && !fontSite,
  'The dev server reads fonts from the package, not from a fonts folder',
)

const hosted = resolve(repoRoot, 'packages/fonts/hosted')
const families = (
  JSON.parse(readFileSync(resolve(hosted, 'manifest.json'), 'utf8')) as {
    families: Record<string, { slug: string }>
  }
).families
const lora = families['Lora']!.slug
const loraFaces = JSON.parse(readFileSync(resolve(hosted, lora, 'faces.json'), 'utf8')) as {
  faces: { file: string }[]
}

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
  page.on('console', check)
  return refusals
}

/** Every request for a hosted font file (a slice or a face list), from any frame. */
function watchFontRequests(page: Page): string[] {
  const urls: string[] = []
  page.on('requestfinished', (request) => {
    if (
      /\/[a-z0-9]+\/(?:[a-f0-9]{16}[^/]*\.woff2|faces\.json)$/.test(new URL(request.url()).pathname)
    )
      urls.push(request.url())
  })
  return urls
}

async function designReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

/** A design whose text elements use these GladOffice families. */
async function fontDesign(page: Page, texts: [string, string][]) {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = texts.map(([fontFamily, text], i) =>
    createText({ text, fontFamily, fontSize: 64, x: 80, y: 120 + i * 200, width: 900 }),
  )
  await dropFile(page, 'Fonts.glad', gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  await expect(frame.getByText(texts[0]![1]).first()).toBeVisible()
  return frame
}

/** Wait until the editor drew `family` in a loaded face. */
async function fontLoaded(frame: Awaited<ReturnType<typeof designReady>>, family: string) {
  await expect
    .poll(
      () =>
        frame.locator('body').evaluate(async (_, name) => {
          await document.fonts.ready
          const faces = [...document.fonts].filter((f) => f.family.replace(/["']/g, '') === name)
          return faces.some((f) => f.status === 'loaded')
        }, family),
      { timeout: 30_000 },
    )
    .toBe(true)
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
  site = fontSite ?? new URL('fonts/', `${baseURL!.replace(/\/*$/, '')}/`).href
  await fallbackFileApis(page)
})

test('the font site serves fonts to the main site', async ({ request }) => {
  test.skip(!fontSite, 'Needs GLADOFFICE_TEST_FONTS_URL (a build with GLADOFFICE_FONTS_URL)')
  const slice = await request.get(new URL(`${lora}/${loraFaces.faces[0]!.file}`, site).href)
  expect(slice.status()).toBe(200)
  expect(slice.headers()['access-control-allow-origin']).toBe('*')
  expect(slice.headers()['cross-origin-resource-policy']).toBe('cross-origin')
  expect(slice.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
  const faces = await request.get(new URL(`${lora}/faces.json`, site).href)
  expect(faces.status()).toBe(200)
  expect(faces.headers()['access-control-allow-origin']).toBe('*')
  expect(faces.headers()['cache-control']).toBe('no-cache')
  const main = await request.get('/')
  const csp = main.headers()['content-security-policy']!
  const origin = new URL(site!).origin
  expect(/font-src [^;]*/.exec(csp)![0]).toContain(origin)
  expect(/connect-src [^;]*/.exec(csp)![0]).toContain(origin)
  // the main site serves no font of its own (a static host may answer with the app page)
  const own = await request.get(`fonts/${lora}/faces.json`)
  expect(own.ok() && (own.headers()['content-type'] ?? '').includes('json')).toBe(false)
})

test('a GladOffice font loads from the font site', async ({ page }) => {
  const refusals = watchRefusals(page)
  const requested = watchFontRequests(page)
  await page.goto('/')
  const frame = await fontDesign(page, [
    ['Lora', 'Quarterly results'],
    ['Ma Shan Zheng', '春日山水'],
  ])
  await fontLoaded(frame, 'Lora')
  await fontLoaded(frame, 'Ma Shan Zheng')
  expect(requested.some((url) => url.endsWith('.woff2'))).toBe(true)
  expect(requested.some((url) => url.endsWith('/faces.json'))).toBe(true)
  expect(requested.filter((url) => !url.startsWith(site!))).toEqual([])
  expect(refusals).toEqual([])
})

test('a font used once draws again offline', async ({ page, context, browserName }) => {
  test.skip(
    browserName === 'webkit',
    'Offline navigation is not emulable in Playwright WebKit (webkitCannotEmulateOffline).',
  )
  await page.goto('/')
  await serviceWorkerInControl(page)
  await fontLoaded(await fontDesign(page, [['Lora', 'Quarterly results']]), 'Lora')
  // the worker keeps what it fetched from the font site, in a cache no release replaces
  await expect
    .poll(() =>
      page.evaluate(async (base) => {
        const cache = await caches.open('gladoffice-fonts')
        const urls = (await cache.keys()).map((request) => request.url)
        return (
          urls.some((url) => url.startsWith(base) && url.endsWith('.woff2')) &&
          urls.some((url) => url.startsWith(base) && url.endsWith('/faces.json'))
        )
      }, site!),
    )
    .toBe(true)
  if (!(await goOffline(page, context, browserName))) return
  await page.goto('/')
  if (browserName === 'chromium') {
    await context.setOffline(false)
    await context.setOffline(true)
  }
  await fontLoaded(await fontDesign(page, [['Lora', 'Quarterly results']]), 'Lora')
})

test('a PDF export embeds subsets of fonts from the font site', async ({ page }, testInfo) => {
  const requested = watchFontRequests(page)
  await page.goto('/')
  const frame = await fontDesign(page, [
    ['Lora', 'Quarterly results'],
    ['Ma Shan Zheng', '春日山水'],
  ])
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PDF').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const bytes = new Uint8Array(await readFile(path))
  const text = (await independentlyReadPdfText(bytes)).replace(/\s/g, '')
  expect(text).toContain('Quarterlyresults')
  expect(text).toContain('春日山水')
  const pdf = await PDFDocument.load(bytes)
  const fonts = pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')
        ? [String(object.get(PDFName.of('BaseFont')))]
        : [],
    )
    .join(' ')
  expect(fonts).toMatch(/Lora/)
  expect(fonts).toMatch(/MaShanZheng/)
  // the subsets were cut from files of the font site
  expect(requested.some((url) => url.startsWith(site!) && url.includes(`/${lora}/`))).toBe(true)
  expect(requested.filter((url) => !url.startsWith(site!))).toEqual([])
})
