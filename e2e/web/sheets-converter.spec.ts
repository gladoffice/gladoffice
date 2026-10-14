// SPDX-License-Identifier: Apache-2.0
// Sheets with the office converter (docs/spec/editors.md, Sheets, Through the office
// converter): xls and ods open through LibreOffice's Calc module with their styles, and
// Save As writes xls. Runs only on a build made with GLADOFFICE_CONVERT_DIR;
// sheets-formats.spec.ts covers the calamine path of a build without it.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import {
  closeActive,
  converterManifest,
  dropFile,
  fallbackFileApis,
  repoRoot,
  saveDownload,
} from './helpers'

// the first conversion on a page downloads the Calc module (about 29 MB compressed)
test.setTimeout(180_000)
const SLOW = 170_000

const MIME = {
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
} as const
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test.beforeEach(async ({ page }) => {
  // conversions outlast the default action and expect timeouts
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
  test.skip(!(await converterManifest(page)), 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
})

/** The active Sheets tab once its grid shows, however long its conversion takes. */
async function sheets(page: Page): Promise<FrameLocator> {
  const panel = page.locator('.editor-panel:not([hidden])')
  await expect(panel.locator('.editor-loading')).toHaveCount(0, { timeout: SLOW })
  const frame = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible({ timeout: SLOW })
  return frame
}

/** A cell's value and its resolved style through the grid's debug API (on in tests). */
const cell = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    type Style = { bl?: number; bg?: { rgb?: string } }
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): {
                getRange(range: string): {
                  getValue(): unknown
                  getCellData(): { s?: string | Style } | null
                }
              }
              getSnapshot(): { styles?: Record<string, Style> }
            }
          }
        }
      }
    ).__gladofficeDebug
    const book = debug?.univerAPI?.getActiveWorkbook()
    const range = book?.getActiveSheet().getRange(at)
    if (!book || !range) return undefined
    const s = range.getCellData()?.s
    const style = typeof s === 'string' ? book.getSnapshot().styles?.[s] : s
    return {
      value: range.getValue(),
      bold: style?.bl === 1,
      // no fill reads as an empty colour
      fill: style?.bg?.rgb?.replace('#', '').toUpperCase().slice(-6) || undefined,
    }
  }, ref)

async function dropFixture(page: Page, format: 'xls' | 'ods'): Promise<FrameLocator> {
  const bytes = await readFile(resolve(repoRoot, `fixtures/generated/styled-workbook.${format}`))
  await dropFile(page, `styled-workbook.${format}`, bytes, MIME[format])
  return sheets(page)
}

/** The styled fixture's first row, as Excel and LibreOffice show it. */
async function expectStyled(frame: FrameLocator) {
  await expect
    .poll(() => cell(frame, 'A1'), { timeout: 30_000 })
    .toEqual({ value: 'Bold', bold: true, fill: undefined })
  expect(await cell(frame, 'B1')).toEqual({ value: 'Fill', bold: false, fill: 'FFFF00' })
  expect((await cell(frame, 'C1'))?.value).toBe(42)
}

for (const format of ['xls', 'ods'] as const)
  test(`${format} opens through the converter with its styles`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const frame = await dropFixture(page, format)
    // a new copy: the tab names the .xlsx it saves as
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
      'styled-workbook.xlsx',
    )
    await expectStyled(frame)
    // Save As offers the converter's formats and starts on the copy's own, xlsx
    const saved = await saveDownload(page, info, `styled-${format}.xlsx`, 'xlsx')
    expect(saved.download.suggestedFilename()).toBe('styled-workbook.xlsx')
    const styles = await (await JSZip.loadAsync(saved.bytes)).file('xl/styles.xml')!.async('string')
    expect(styles).toMatch(/<b(\s+val="(true|1)")?\s*\/>/)
    expect(styles).toMatch(/patternType="solid"[^]*?FFFF00/i)
    expect(errors).toEqual([])
  })

test('Save As xls writes an Excel 97 file that reopens', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await dropFixture(page, 'ods')
  const chooser = page.locator('#save-format-dialog')
  const saved = await saveDownload(page, info, 'styled.xls', 'xls')
  expect(saved.download.suggestedFilename()).toBe('styled-workbook.xls')
  expect([...saved.bytes.subarray(0, 8)]).toEqual(OLE2)
  await expect(chooser).toBeHidden()
  // the tab reopens on the saved file, which converts again
  await expectStyled(await sheets(page))
  // and the saved file opens on its own
  await closeActive(page)
  await dropFile(page, 'Reopened.xls', saved.bytes, MIME.xls)
  const frame = await sheets(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('Reopened.xlsx')
  await expectStyled(frame)
  expect(errors).toEqual([])
})
