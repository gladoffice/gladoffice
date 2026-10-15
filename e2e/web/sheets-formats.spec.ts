// SPDX-License-Identifier: Apache-2.0
// Spreadsheet formats beyond xlsx (docs/spec/architecture.md, File formats): xlsm keeps
// its macros; xls, ods, csv and tsv open as converted workbooks that save as xlsx. On a
// build with the office converter xls and ods go through it and stay themselves, so
// xlsx is chosen in Save As (sheets-converter.spec.ts).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import {
  closeActive,
  dropFile,
  converterManifest,
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
  saveDownload,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** A cell's value through the grid's debug API (the debug hooks are on in tests). */
const cell = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(range: string): { getValue(): unknown } }
            }
          }
        }
      }
    ).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getRange(at).getValue()
  }, ref)

async function openSheet(page: Page, path: string) {
  await openFile(page, path)
  // an xls or ods may first download the office converter
  await expect(
    page.frameLocator('iframe[data-editor-kind="sheets"]').last().locator('#univer-container'),
  ).toBeVisible({ timeout: 170_000 })
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  return frame
}

for (const format of ['xls', 'ods'] as const) {
  test(`${format} opens as a converted workbook that saves as xlsx`, async ({ page }, testInfo) => {
    const frame = await openSheet(
      page,
      resolve(repoRoot, `fixtures/generated/legacy-workbook.${format}`),
    )
    await expect.poll(() => cell(frame, 'A1')).toBe('Old')
    await expect.poll(() => cell(frame, 'B1')).toBe(10)
    // with the converter the workbook is the file itself: xlsx is another format
    const converter = !!(await converterManifest(page))
    const saved = await saveDownload(
      page,
      testInfo,
      `converted-${format}.xlsx`,
      converter ? 'xlsx' : undefined,
    )
    expect(saved.download.suggestedFilename()).toBe('legacy-workbook.xlsx')
    const zip = await JSZip.loadAsync(saved.bytes)
    // inline (calamine) or shared (the office converter)
    const text = await Promise.all(
      ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml'].map(
        (name) => zip.file(name)?.async('string') ?? '',
      ),
    )
    expect(text.join('')).toContain('Old')
  })
}

test('CSV charset ties follow the UI language when opening a file', async ({ page }) => {
  test.slow() // the dev server compiles each language on its first open
  for (const [language, lang, hex, header, place] of [
    ['日本語', 'ja-JP', '93738e732c906c8cfb0a938c8b9e2c33370a', '都市', '東京'],
    ['简体中文', 'zh-CN', 'b3c7cad02cc8cbbfda0ab1b1bea92c33370a', '城市', '北京'],
    ['繁體中文', 'zh-TW', 'b8eaaec62ca448a4660abb4fa55f2c33370a', '資料', '臺北'],
  ] as const) {
    await page.locator('#language-button').click()
    await page.getByRole('menuitemradio', { name: language, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await dropFile(page, `${language}.csv`, Buffer.from(hex, 'hex'), 'text/csv')
    await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
      timeout: 120_000,
    })
    const frame = await editor(page, 'sheets')
    await expect.poll(() => cell(frame, 'A1')).toBe(header)
    await expect.poll(() => cell(frame, 'A2')).toBe(place)
    await expect.poll(() => cell(frame, 'B2')).toBe(37)
  }
})

test('csv and tsv open as workbooks', async ({ page }, testInfo) => {
  for (const [name, text] of [
    ['prices.csv', 'Item,Price\nApples,3\nPears,4.5\n'],
    ['prices.tsv', 'Item\tPrice\nApples\t3\n'],
  ] as const) {
    const path = testInfo.outputPath(name)
    await writeFile(path, text)
    const frame = await openSheet(page, path)
    await expect.poll(() => cell(frame, 'A2')).toBe('Apples')
    await expect.poll(() => cell(frame, 'B2')).toBe(3)
    const saved = await saveDownload(page, testInfo, name.replace(/\.\w+$/, '.xlsx'))
    expect(saved.download.suggestedFilename()).toBe(name.replace(/\.\w+$/, '.xlsx'))
    await closeActive(page)
  }
})

/** The active sheet's row count through the grid's debug API. */
const rowCount = (frame: FrameLocator) =>
  frame.locator('body').evaluate(() => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: { getActiveWorkbook(): { getActiveSheet(): { getMaxRows(): number } } }
        }
      }
    ).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getMaxRows()
  })

test.describe('large CSV performance', () => {
  // Recording the editor's asset requests and DOM snapshots distorts this wall-time
  // measurement. Keep the real file/UI path and both budgets, without trace capture.
  test.use({ trace: 'off' })

  // editors.md, Large CSVs: 1,048,576 rows produce a 190 MiB worksheet part.
  test('a 40 MB CSV edits saves and reopens within its time budget', async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    const TIME_BUDGET_MS = 25_000
    const rows = 1_048_576
    const countries = ['AU","AUS","Australia', 'CN","CHN","China', 'FR","FRA","France']
    const lines: string[] = []
    for (let i = 0; i < rows; i++)
      lines.push(`"${16777216 + i * 256}","${16777471 + i * 256}","${countries[i % 3]}"`)
    const path = testInfo.outputPath('ip-to-country.csv')
    await writeFile(path, lines.join('\r\n'))
    lines.length = 0
    const started = Date.now()
    const frame = await openSheet(page, path)
    await expect.poll(() => cell(frame, 'A1'), { timeout: TIME_BUDGET_MS }).toBe(16777216)
    await expect.poll(() => rowCount(frame)).toBeGreaterThanOrEqual(rows)
    const elapsed = Date.now() - started
    testInfo.annotations.push({ type: 'open time', description: `${elapsed} ms` })
    console.info(`a 47 MB CSV opened in ${elapsed} ms`)
    // A startup budget miss must not hide a save or reopen regression.
    expect.soft(elapsed).toBeLessThan(TIME_BUDGET_MS)
    // nothing was cut, so no notice
    await expect(frame.locator('.app-toast.error')).toHaveCount(0)
    // Type into the selected A1 cell through the real grid editor.
    await frame.locator('#univer-container [contenteditable="true"]').first().focus()
    await page.keyboard.type('large sheet edit')
    await page.keyboard.press('Enter')
    await expect.poll(() => cell(frame, 'A1')).toBe('large sheet edit')
    const saved = await saveDownload(page, testInfo, 'ip-to-country.xlsx')
    const zip = await JSZip.loadAsync(saved.bytes)
    const sst = await zip.file('xl/sharedStrings.xml')!.async('string')
    expect(sst).toContain('Australia')
    await closeActive(page)
    const reopened = await openSheet(page, saved.path)
    await expect.poll(() => cell(reopened, 'A1')).toBe('large sheet edit')
    await expect.poll(() => cell(reopened, 'B1')).toBe(16777471)
    const totalMs = Date.now() - started
    console.info(`large CSV edit/save/reopen: ${totalMs} ms`)
    expect(totalMs).toBeLessThan(90_000)
  })
})

test('a CSV longer than a sheet opens its first 1,048,576 rows and says so', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const path = testInfo.outputPath('long.csv')
  await writeFile(path, '1\n'.repeat(1_048_576 + 5))
  const frame = await openSheet(page, path)
  await expect(frame.locator('.app-toast.error')).toContainText('Only part of this file was opened')
  expect(await rowCount(frame)).toBeGreaterThanOrEqual(1_048_576)
  await expect.poll(() => cell(frame, 'A1')).toBe(1)
})

test('xlsm opens and keeps its macros on save', async ({ page }, testInfo) => {
  await openSheet(
    page,
    resolve(repoRoot, 'apps/sheets/fixtures/generated/compatibility-macro.xlsm'),
  )
  const saved = await saveDownload(page, testInfo, 'macros.xlsm')
  expect(saved.download.suggestedFilename()).toBe('compatibility-macro.xlsm')
  const zip = await JSZip.loadAsync(saved.bytes)
  expect(zip.file('xl/vbaProject.bin')).not.toBeNull()
})
