// SPDX-License-Identifier: Apache-2.0
// Opening PowerPoint files (docs/spec/editors.md, 8b step 5): the new Slides imports
// a .pptx, compatibility mode (GenOffice Slides) takes the ones it cannot edit yet,
// and the shell's strip switches between them.
import { expect, test, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { resolve } from 'node:path'
import { fallbackFileApis, openFile, repoRoot } from './helpers'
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

test('New Slides opens a blank deck in the new Slides', async ({ page }) => {
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(1)
  await expect(frame.locator('textarea[data-speaker-notes]')).toBeVisible()
  await expect(page.locator('[data-import-strip]')).toHaveCount(0)
})

test('placeholder-only deck opens in the new Slides', async ({ page }) => {
  await openFile(page, simple)
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(5)
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  // its text boxes keep their margins and shrink autofit now: nothing is approximated, so
  // the strip has no details to show
  const strip = page.locator('[data-import-strip="imported"]')
  await expect(strip).toBeVisible()
  await expect(strip.getByRole('button', { name: 'Details' })).toHaveCount(0)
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
  // Calibri is drawn with Carlito's files, under its own name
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
    .toBe(true)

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
  const strip = page.locator('[data-import-strip="imported"]').last()
  await strip.getByRole('button', { name: 'Details' }).click()
  await expect(strip.locator('[data-import-fonts]')).toContainText('Aptos')
})

test('a complex pptx opens in compatibility mode with a way back', async ({ page }) => {
  await openFile(page, chart)
  const compat = await slidesReady(page)
  await expect(compat.locator('.stage-wrap .konvajs-content canvas').first()).toBeVisible({
    timeout: 30_000,
  })
  const strip = page.locator('[data-import-strip="compat"]')
  await expect(strip).toContainText('charts')
  await strip.getByRole('button', { name: 'Open in the new Slides anyway' }).click()
  const frame = await slidesReady(page)
  await expect(frame.locator('[data-slide-rail] [data-page-thumb]')).toHaveCount(1)
  await expect(frame.getByText('Quarterly numbers').first()).toBeVisible()
  // the chart shows as a picture there (its data stays editable in compatibility mode)
  await expect(
    frame.locator('[data-el-type="image"] img[src^="data:image/svg+xml"]').first(),
  ).toBeVisible()
  // the strip says so; one tab, in the same place
  const imported = page.locator('[data-import-strip="imported"]')
  await imported.getByRole('button', { name: 'Details' }).click()
  await expect(imported.getByText('Charts (now pictures) and unsupported objects')).toBeVisible()
  await expect(page.locator('.tab')).toHaveCount(1)
  // and back again
  await imported.getByRole('button', { name: 'Open in compatibility mode' }).click()
  await expect(page.locator('[data-import-strip="compat"]')).toContainText(
    'open in compatibility mode',
  )
  await expect(page.locator('.tab')).toHaveCount(1)
})

test('a pptx edited in the new Slides saves as pptx after asking where', async ({
  page,
}, testInfo) => {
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
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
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
  await expect(page.locator('[data-import-strip]')).not.toContainText(family)
})
