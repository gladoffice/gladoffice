// SPDX-License-Identifier: Apache-2.0
// Sheets output in the browser (docs/spec/editors.md, Spreadsheet, Formats and output):
// Export CSV, Print, Export PDF and Insert › Screenshot. Downloads stand in for the save
// dialog because the tests turn the File System Access API off.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { editor, fallbackFileApis, openFile, saveDownload } from './helpers'
import { independentlyReadPdfText } from './pdf-helpers'

type Prints = Window & { __prints?: string[] }

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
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
  // A4 portrait, the default page setup
  const { width, height } = pdf.getPage(0).getSize()
  expect(Math.round(width)).toBe(595)
  expect(Math.round(height)).toBe(842)
  // the text is real PDF text, not part of the page picture
  const text = await independentlyReadPdfText(bytes)
  expect(text).toContain('Item 1')
  expect(text).toContain('Item 120')
  await expect(frame.locator('.status-msg')).toContainText('ledger.pdf')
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
  await frame.getByRole('button', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Screenshot' }).click()
  await expect(frame.locator('.status-msg')).toContainText('Picture inserted')
  const saved = await saveDownload(page, testInfo, 'shot.xlsx', 'xlsx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const media = Object.keys(zip.files).filter((name) => name.startsWith('xl/media/'))
  expect(media).toHaveLength(1)
  const png = await zip.file(media[0]!)!.async('uint8array')
  // PNG header, then the IHDR width and height
  const view = new DataView(png.buffer, png.byteOffset)
  expect([view.getUint32(16), view.getUint32(20)]).toEqual([320, 200])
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
  await frame.getByRole('button', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Screenshot' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as Window & { __asked?: number }).__asked))
    .toBe(1)
  await expect(frame.locator('.status-msg')).not.toContainText(/Picture inserted|Capture failed/)
  await expect(frame.locator('[data-print-visual]')).toHaveCount(0)
})
