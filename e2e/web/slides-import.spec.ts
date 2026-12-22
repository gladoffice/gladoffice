// SPDX-License-Identifier: Apache-2.0
// Opening PowerPoint files (docs/spec/editors.md, 8b step 5): Slides imports every
// .pptx, and the shell's strip lists what it shows differently or cannot edit yet.
import { expect, test, type Download, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { resolve } from 'node:path'
import { fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

const simple = resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')
const chart = resolve(repoRoot, 'fixtures/generated/chart-deck.pptx')

const slidesFrame = (page: Page) => page.frameLocator('iframe[data-editor-kind="slides"]').last()

async function slidesReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="slides"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return slidesFrame(page)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('New Slides opens a blank deck in Slides', async ({ page }) => {
  await page.locator('.create-card.slides').click()
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(1)
  await expect(frame.locator('textarea[data-speaker-notes]')).toBeVisible()
  await expect(page.locator('[data-import-strip]')).toHaveCount(0)
})

test('placeholder-only deck opens in Slides', async ({ page }) => {
  await openFile(page, simple)
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(5)
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  // its text boxes keep their margins and shrink autofit now: nothing is approximated, so
  // there is no strip
  await expect(page.locator('[data-import-strip]')).toHaveCount(0)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(
    '01_standard_business.pptx',
  )
})

test('Export as PDF keeps a deck’s text as real text', async ({ page }, testInfo) => {
  await openFile(page, simple)
  const frame = await slidesReady(page)
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  await frame.getByRole('button', { name: 'Export', exact: true }).first().click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PDF').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  const path = testInfo.outputPath('deck.pdf')
  await download.saveAs(path)
  // Calibri text is drawn as PDF text in its metric-compatible face, not as a picture
  expect(await independentlyReadPdfText(await readFile(path))).toContain('Q3 Business Review')
})

test('Office fonts draw in metric-compatible faces; fonts the app lacks are named', async ({
  page,
}, testInfo) => {
  await openFile(page, simple)
  const frame = await slidesReady(page)
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  // Calibri is drawn with Carlito's files, under its own name; a device that has Calibri
  // (Windows) draws it in its own face and declares no Carlito for it (docs/spec/fonts.md)
  const installed = await frame.locator('body').evaluate(() =>
    new FontFace('Calibri installed', 'local("Calibri")').load().then(
      () => true,
      () => false,
    ),
  )
  await expect
    .poll(() =>
      frame
        .locator('body')
        .evaluate(() =>
          [...document.fonts].some(
            (f) => f.family.replace(/"/g, '') === 'Calibri' && f.status === 'loaded',
          ),
        ),
    )
    .toBe(!installed)

  // the same deck in Aptos, a font the app has no face for: the strip names it
  const zip = await JSZip.loadAsync(await readFile(simple))
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)))
    zip.file(
      name,
      (await zip.file(name)!.async('string')).replaceAll('typeface="Calibri"', 'typeface="Aptos"'),
    )
  const theme = Object.keys(zip.files).find((n) => /^ppt\/theme\/theme\d+\.xml$/.test(n))!
  zip.file(
    theme,
    (await zip.file(theme)!.async('string')).replaceAll('typeface="Calibri"', 'typeface="Aptos"'),
  )
  const aptos = testInfo.outputPath('aptos.pptx')
  await writeFile(aptos, await zip.generateAsync({ type: 'uint8array' }))
  await openFile(page, aptos)
  await slidesReady(page)
  // the font notice names it (docs/spec/fonts.md, Font substitution notice)
  const notice = page.locator('.editor-panel:not([hidden]) [data-font-notice]')
  await notice.getByRole('button', { name: 'Details' }).click()
  await expect(notice.locator('[data-font-notice-details]')).toContainText(
    'Aptos → a similar font (different look)',
  )
})

test('a pptx with features the editor cannot edit yet opens in Slides and lists them', async ({
  page,
}, testInfo) => {
  await openFile(page, chart)
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(1)
  await expect(frame.getByText('Quarterly numbers').first()).toBeVisible()
  // the chart the editor cannot draw shows as its picture
  await expect(
    frame.locator('[data-el-type="image"] img[src^="data:image/svg+xml"]').first(),
  ).toBeVisible()
  // the strip lists it, and offers no other editor
  const strip = page.locator('[data-import-strip]')
  await strip.getByRole('button', { name: 'Details' }).click()
  await expect(strip.getByText('Charts (now images) and unsupported objects')).toBeVisible()
  await expect(strip.getByRole('button', { name: /^Open in/ })).toHaveCount(0)
  await expect(page.locator('.tab')).toHaveCount(1)
  // left alone, the chart is saved as it was
  const saved = await saveDownload(page, testInfo, 'chart.pptx')
  const { unzipSync } = await import('fflate')
  const before = unzipSync(new Uint8Array(await readFile(chart)))
  const after = unzipSync(new Uint8Array(saved.bytes))
  const charts = Object.keys(before).filter((n) => /^ppt\/charts\/[^/]+\.xml$/.test(n))
  expect(charts.length).toBeGreaterThan(0)
  for (const name of charts)
    expect(Buffer.from(after[name]!).equals(Buffer.from(before[name]!)), name).toBe(true)
})

test('a pptx edited in Slides saves as pptx after asking where', async ({ page }, testInfo) => {
  await openFile(page, simple)
  const frame = await slidesReady(page)
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  // the first save asks where, suggesting the file's own name: cancel it
  await page.evaluate(() => {
    const w = window as Window & { suggested?: string[] }
    w.suggested = []
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName: string }) => {
        w.suggested!.push(options.suggestedName)
        // closed after it showed: an abort within 500 ms is a broken picker (shell.md, Saving)
        await new Promise((resolve) => setTimeout(resolve, 800))
        throw new DOMException('The user aborted a request.', 'AbortError')
      },
    })
  })
  await frame.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+s')
  await expect
    .poll(() => page.evaluate(() => (window as Window & { suggested?: string[] }).suggested))
    .toEqual(['01_standard_business.pptx'])
  // without a picker the save downloads a rebuilt PowerPoint file
  await page.evaluate(() =>
    Object.defineProperty(window, 'showSaveFilePicker', { configurable: true, value: undefined }),
  )
  // a Save pressed while the cancelled one still ends joins it: press again until it downloads
  let saved: Download | undefined
  await expect(async () => {
    const next = page.waitForEvent('download', { timeout: 5_000 })
    await page.keyboard.press('Control+s')
    saved = await next
  }).toPass({ timeout: 60_000 })
  const download = saved!
  expect(download.suggestedFilename()).toBe('01_standard_business.pptx')
  const path = testInfo.outputPath('saved.pptx')
  await download.saveAs(path)
  const { unzipSync, strFromU8 } = await import('fflate')
  const zip = unzipSync(new Uint8Array(await readFile(path)))
  expect(Object.keys(zip).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(5)
  expect(strFromU8(zip['ppt/slides/slide1.xml']!)).toContain('Q3 Business Review')
  // saved onto the original: with no edit, every slide, layout, master and theme part is
  // the same bytes
  const original = unzipSync(new Uint8Array(await readFile(simple)))
  for (const name of Object.keys(original).filter((n) =>
    /^ppt\/(slides|slideLayouts|slideMasters|theme)\/[^/]+\.xml$/.test(n),
  ))
    expect(Buffer.from(zip[name]!).equals(Buffer.from(original[name]!)), name).toBe(true)
})

test('a deck’s embedded font draws its text', async ({ page }, testInfo) => {
  // a deck whose theme fonts are a family no one else has, embedded (a repository font)
  const zip = await JSZip.loadAsync(await readFile(simple))
  const family = 'GladOffice Embedded Test'
  zip.file(
    'ppt/fonts/font1.fntdata',
    await readFile(resolve(repoRoot, 'packages/ui/src/fonts/Carlito-Regular.ttf')),
  )
  const rels = await zip.file('ppt/_rels/presentation.xml.rels')!.async('string')
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdGladOfficeFont" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.fntdata"/></Relationships>',
    ),
  )
  const presentation = await zip.file('ppt/presentation.xml')!.async('string')
  zip.file(
    'ppt/presentation.xml',
    presentation.replace(
      /(<p:notesSz[^>]*\/>)/,
      `$1<p:embeddedFontLst><p:embeddedFont><p:font typeface="${family}"/><p:regular r:id="rIdGladOfficeFont"/></p:embeddedFont></p:embeddedFontLst>`,
    ),
  )
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types.replace(
      '<Default ',
      '<Default Extension="fntdata" ContentType="application/x-fontdata"/><Default ',
    ),
  )
  const theme = await zip.file('ppt/theme/theme1.xml')!.async('string')
  zip.file(
    'ppt/theme/theme1.xml',
    theme.replace(/(<a:(?:major|minor)Font><a:latin typeface=")[^"]*"/g, `$1${family}"`),
  )
  const path = testInfo.outputPath('embedded-font.pptx')
  await writeFile(path, await zip.generateAsync({ type: 'uint8array' }))

  await openFile(page, path)
  const frame = await slidesReady(page)
  const title = frame.getByText('Q3 Business Review').first()
  await expect(title).toBeVisible()
  // the face is the deck's, registered from its bytes and loaded
  expect(
    await title.evaluate(async (el, family) => {
      await document.fonts.ready
      const loaded = [...document.fonts].some(
        (f) => f.family.replace(/"/g, '') === family && f.status === 'loaded',
      )
      return loaded && getComputedStyle(el).fontFamily.includes(family)
    }, family),
  ).toBe(true)
  // and it is not reported as missing
  await expect(page.locator('[data-font-notice]')).toHaveCount(0)
})

test('a TIFF picture in a pptx shows in Slides', async ({ page }) => {
  await openFile(page, resolve(repoRoot, 'packages/pptx-artboard/tests/fixtures/group-tiff.pptx'))
  const frame = await slidesReady(page)
  const picture = frame.locator('[data-el-type="image"] img[src^="data:image/png"]').first()
  await expect(picture).toBeVisible()
  expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})
