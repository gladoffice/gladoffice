// SPDX-License-Identifier: Apache-2.0
// Sheets output in the browser (docs/spec/editors.md, Spreadsheet, Formats and output):
// Export CSV, Print, Export PDF and Insert › Screenshot. Downloads stand in for the save
// dialog because the tests turn the File System Access API off.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import {
  continueReplacedFonts,
  dropOn,
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
  saveDownload,
} from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'
import { cell } from './sheets-helpers'
import { api, select } from './sheets-nightly-helpers'

type Prints = Window & { __prints?: string[] }

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    // A4, with the same number format as the US
    localStorage.setItem('gladoffice.ui.region', 'GB')
    // Headless browsers print silently; record which document asked instead.
    window.print = () => {
      const top = window.top as Prints
      top.__prints = [
        ...(top.__prints ?? []),
        document.querySelector('.sheet-page') ? 'pages' : 'app',
      ]
    }
  })
  await page.goto('/')
})

/** A workbook from a csv (it opens as `<name>.xlsx`), with `rows` data rows. */
async function openSheet(page: Page, name: string, rows = 3): Promise<FrameLocator> {
  const lines = ['Item,Price', ...Array.from({ length: rows }, (_, i) => `Item ${i + 1},${i + 1}`)]
  const path = test.info().outputPath(name)
  await writeFile(path, `${lines.join('\n')}\n`)
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await expect(frame.locator('.status-msg')).toContainText(
    /Streaming .+: \d+ rows available\.|Workbook fully loaded/,
  )
  return frame
}

/**
 * Runs `script` in the page and every frame. A stand-in for `page.addInitScript`, which
 * WebKit does not apply to the app's pages after a reload (the mocked API stayed native).
 */
async function inEveryFrame(page: Page, script: () => void): Promise<void> {
  for (const frame of page.frames()) await frame.evaluate(script)
}

async function fileMenu(frame: FrameLocator, item: RegExp): Promise<void> {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: item }).click()
}

const prints = (page: Page) => page.evaluate(() => (window as Prints).__prints ?? [])

test('File › Export CSV saves the active sheet as <stem>.csv', async ({ page }, testInfo) => {
  const frame = await openSheet(page, 'prices.csv')
  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export CSV/)
  const download = await next
  expect(download.suggestedFilename()).toBe('prices.csv')
  const path = testInfo.outputPath('exported.csv')
  await download.saveAs(path)
  const bytes = await readFile(path)
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  expect(bytes.subarray(3).toString('utf8')).toMatch(/^Item,Price\r?\nItem 1,1\r?\n/)
})

test("Ctrl+P and File › Print print the sheet's pages, not the app", async ({ page }) => {
  const frame = await openSheet(page, 'ledger.csv', 120)
  await frame
    .locator('canvas[id^="univer-sheet-main-canvas"]')
    .click({ position: { x: 200, y: 120 } })
  await page.keyboard.press('ControlOrMeta+p')
  const printed = frame.frameLocator('iframe.sheets-print')
  await expect(printed.locator('.sheet-page').first()).toContainText('Item 1')
  // 120 rows do not fit one A4 page; the last row is on the last page
  expect(await printed.locator('.sheet-page').count()).toBeGreaterThan(1)
  await expect(printed.locator('.sheet-page').last()).toContainText('Item 120')
  await expect.poll(() => prints(page)).toEqual(['pages'])

  await fileMenu(frame, /^Print/)
  await expect.poll(() => prints(page)).toEqual(['pages', 'pages'])
})

test('a value typed but not entered is in the print and in an export, with its formula', async ({
  page,
}, testInfo) => {
  const frame = await openSheet(page, 'orders.csv')
  await api(frame, "api.getActiveWorkbook().getActiveSheet().getRange('C2').setFormula('=B2*2')")
  await expect.poll(() => cell(frame, 'C2')).toBe(2)
  const type = async (value: string) => {
    await select(frame, 'B2')
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.type(value)
    await expect
      .poll(() => api<boolean>(frame, 'return api.getActiveWorkbook().isCellEditing()'))
      .toBe(true)
  }
  await type('777')
  await page.keyboard.press('ControlOrMeta+p')
  const row = frame.frameLocator('iframe.sheets-print').locator('.sheet-page tbody tr').nth(1)
  await expect(row.locator('td')).toHaveText(['Item 1', '777', '1554'])
  await expect.poll(() => prints(page)).toEqual(['pages'])

  await type('888')
  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export CSV/)
  const path = testInfo.outputPath('orders-exported.csv')
  await (await next).saveAs(path)
  expect(await readFile(path, 'utf8')).toContain('Item 1,888,1776')

  // entered, and printed before the formula has calculated
  await type('999')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+p')
  await expect(row.locator('td')).toHaveText(['Item 1', '999', '1998'])
})

test('File › Export PDF saves one PDF page per print page', async ({ page }, testInfo) => {
  const frame = await openSheet(page, 'ledger.csv', 120)
  await fileMenu(frame, /^Print/)
  // the print frame is laid out asynchronously (its fonts load first)
  const printed = frame.frameLocator('iframe.sheets-print').locator('.sheet-page')
  await expect.poll(() => printed.count()).toBeGreaterThan(1)
  const pages = await printed.count()

  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export PDF/)
  const download = await next
  expect(download.suggestedFilename()).toBe('ledger.pdf')
  const path = testInfo.outputPath('ledger.pdf')
  await download.saveAs(path)
  const bytes = await readFile(path)
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  const pdf = await PDFDocument.load(bytes)
  expect(pdf.getPageCount()).toBe(pages)
  // portrait on the region's paper, the default page setup
  const { width, height } = pdf.getPage(0).getSize()
  expect(Math.round(width)).toBe(595)
  expect(Math.round(height)).toBe(842)
  // the text is real PDF text, not part of the page picture
  const text = await independentlyReadPdfText(bytes)
  expect(text).toContain('Item 1')
  expect(text).toContain('Item 120')
  await expect(frame.locator('.status-msg')).toContainText('ledger.pdf')

  await page.evaluate(() => localStorage.setItem('gladoffice.ui.region', 'US'))
  const letter = page.waitForEvent('download')
  await fileMenu(frame, /^Export PDF/)
  const letterPath = testInfo.outputPath('letter.pdf')
  await (await letter).saveAs(letterPath)
  const size = (await PDFDocument.load(await readFile(letterPath))).getPage(0).getSize()
  expect([Math.round(size.width), Math.round(size.height)]).toEqual([612, 792])
})

test("Export PDF prints fixture 02's overflowing text on a second page across", async ({
  page,
}, testInfo) => {
  // docs/spec/editors/spreadsheet.md, Text running past the last column: the Fonts sheet has text in
  // A and B only, but its long rows run on past B, so the printed range covers them and
  // A4 cuts it in two pages across: A to C, then the columns with the rows' tails.
  await openFile(page, resolve(repoRoot, 'fixtures/sheets/02-fonts-fills-borders.xlsx'))
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  const next = page.waitForEvent('download')
  await fileMenu(frame, /^Export PDF/)
  await continueReplacedFonts(page, 'Georgia')
  const download = await next
  const path = testInfo.outputPath('fonts.pdf')
  await download.saveAs(path)
  const bytes = await readFile(path)
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 })
  try {
    const doc = await task.promise
    const text = async (number: number) =>
      (await (await doc.getPage(number)).getTextContent()).items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
    expect(await text(1)).toContain('Brand style guide')
    // the second page holds no cell of its own, only the tails of the long rows
    const second = await text(2)
    // the 20 pt row's whole tail, as on Excel's page 2 across (Georgia's "zy dog" alone
    // passed while that tail lost "og": the print frame laid Calibri out in Arial)
    expect(second).toMatch(/lazy\s*dog/)
    expect(second).not.toContain('Calibri')
  } finally {
    await task.destroy()
  }
})

test('Insert › Screenshot inserts the captured screen as a picture', async ({
  page,
  browserName,
}, testInfo) => {
  // Linux WebKit here has no media pipeline: a canvas stream never plays in a <video>
  // (play() never settles), so the stand-in screen cannot be captured. Safari: checked
  // by hand (TODO.md).
  test.skip(browserName === 'webkit', 'Linux WebKit cannot play a MediaStream')
  const frame = await openSheet(page, 'shot.csv')
  await inEveryFrame(page, () => {
    // A 320×200 "screen": a canvas stream stands in for the browser's picker.
    // Keep the picker substitute stable across WebKit MediaDevices wrappers.
    MediaDevices.prototype.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 200
      const context = canvas.getContext('2d')!
      const paint = () => {
        context.fillStyle = 'rgb(200, 30, 30)'
        context.fillRect(0, 0, 320, 200)
      }
      paint()
      const stream = canvas.captureStream(10)
      // keep frames coming until the capture stops
      const timer = setInterval(paint, 50)
      stream.getVideoTracks()[0]!.addEventListener('ended', () => clearInterval(timer))
      return stream
    }
  })
  await frame.getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Screenshot' }).click()
  await expect(frame.locator('.status-msg')).toContainText('Image inserted')
  const saved = await saveDownload(page, testInfo, 'shot.xlsx', 'xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const media = Object.keys(zip.files).filter((name) => name.startsWith('xl/media/'))
  expect(media).toHaveLength(1)
  const png = await zip.file(media[0]!)!.async('uint8array')
  // PNG header, then the IHDR width and height
  const view = new DataView(png.buffer, png.byteOffset)
  expect([view.getUint32(16), view.getUint32(20)]).toEqual([320, 200])
})

test('a picture dropped on the grid lands in the sheet; a workbook dropped there opens in its own tab', async ({
  page,
}, testInfo) => {
  const frame = await openSheet(page, 'drop.csv')
  const tabs = await page.locator('.tab').count()
  const canvas = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
  const file = (path: string) => readFile(resolve(repoRoot, 'e2e/fixtures/conversion-matrix', path))
  await dropOn(canvas, 'pic.png', 'image/png', await file('pic.png'))
  await expect(frame.locator('.status-msg')).toContainText('Image inserted')
  await expect(page.locator('.tab')).toHaveCount(tabs)
  const saved = await saveDownload(page, testInfo, 'drop.xlsx', 'xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(Object.keys(zip.files).filter((name) => name.startsWith('xl/media/'))).toHaveLength(1)

  await dropOn(canvas, 'other.csv', 'text/csv', Buffer.from('a,b\n1,2\n'))
  await expect(page.locator('.tab')).toHaveCount(tabs + 1)
})

test('Insert › Screenshot does nothing when the picker is closed', async ({ page }) => {
  const frame = await openSheet(page, 'closed.csv')
  await inEveryFrame(page, () => {
    // Keep the picker substitute stable across WebKit MediaDevices wrappers.
    MediaDevices.prototype.getDisplayMedia = async () => {
      ;(window.top as Window & { __asked?: number }).__asked = 1
      throw new DOMException('Permission denied', 'NotAllowedError')
    }
  })
  await frame.getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Screenshot' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as Window & { __asked?: number }).__asked))
    .toBe(1)
  await expect(frame.locator('.status-msg')).not.toContainText(/Image inserted|Capture failed/)
  await expect(frame.locator('[data-print-visual]')).toHaveCount(0)
})

/** A 1×1 lossy WebP (an opaque photo: saved as a JPEG). */
const WEBP_BASE64 = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'

/** A workbook whose sheet shows one picture stored as WebP. */
async function webpWorkbook(): Promise<Buffer> {
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
  const O = 'application/vnd.openxmlformats-officedocument'
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="webp" ContentType="image/webp"/><Override PartName="/xl/workbook.xml" ContentType="${O}.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${O}.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="${O}.drawing+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Photo" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Photo</t></is></c></row></sheetData><drawing r:id="rId1"/></worksheet>`,
  )
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/drawings/drawing1.xml',
    `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}"><xdr:twoCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>6</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Picture 1"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
  )
  zip.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/image" Target="../media/image1.webp"/></Relationships>`,
  )
  zip.file('xl/media/image1.webp', WEBP_BASE64, { base64: true })
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('a WebP picture in a workbook saves as a JPEG or PNG', async ({ page }, testInfo) => {
  // docs/spec/architecture.md, Office compatibility on save: pictures
  const path = testInfo.outputPath('photo.xlsx')
  await writeFile(path, await webpWorkbook())
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  const saved = await saveDownload(page, testInfo, 'photo-saved.xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const media = Object.keys(zip.files).filter((name) => /^xl\/media\/.+\./.test(name))
  expect(media).toHaveLength(1)
  expect(media[0]).toMatch(/\.jpg$/)
  const jpeg = await zip.file(media[0]!)!.async('uint8array')
  expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8])
  const rels = await zip.file('xl/drawings/_rels/drawing1.xml.rels')?.async('string')
  expect(rels ?? '').not.toContain('.webp')
  expect(await zip.file('[Content_Types].xml')!.async('string')).toContain('Extension="jpg"')
})

test('the print frame lays Calibri out in Carlito when Calibri is not installed', async ({
  page,
}) => {
  // docs/spec/fonts.md, Sheets: the print frame carries the grid's Calibri alias, so the
  // printed text has Carlito's (Calibri's) widths, not those of an Arial fallback, which
  // runs about 9% wider and once cut text running past the last column short
  const frame = await openSheet(page, 'fonts.csv')
  await fileMenu(frame, /^Print/)
  const printed = frame.frameLocator('iframe.sheets-print')
  await expect(printed.locator('.sheet-page').first()).toContainText('Item 1')
  // the frame loads its fonts after its pages are in
  await expect(async () => {
    const widths = await printed.locator('body').evaluate((body) => {
      const width = (family: string) => {
        const span = body.ownerDocument.createElement('span')
        span.style.cssText = `font: 20pt ${family}; white-space: nowrap; position: absolute`
        span.textContent = 'The quick brown fox jumps over the lazy dog'
        body.append(span)
        const result = span.getBoundingClientRect().width
        span.remove()
        return result
      }
      return { calibri: width('Calibri'), arial: width('Arial') }
    })
    expect(widths.calibri).toBeGreaterThan(0)
    expect(widths.calibri).toBeLessThan(widths.arial * 0.95)
  }).toPass({ timeout: 30_000 })
})
