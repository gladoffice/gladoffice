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
