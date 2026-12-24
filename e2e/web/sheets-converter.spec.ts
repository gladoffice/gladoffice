// SPDX-License-Identifier: Apache-2.0
// Sheets with the office converter (docs/spec/editors.md, Sheets, Through the office
// converter): xls and ods open through LibreOffice's Calc module with their styles, as
// themselves, and Save and Save As write them back. Runs only on a build made with GLADOFFICE_CONVERT_DIR;
// sheets-formats.spec.ts covers the calamine path of a build without it.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import * as CFB from 'cfb'
import JSZip from 'jszip'
import {
  closeActive,
  converterManifest,
  dropFile,
  fallbackFileApis,
  repoRoot,
  saveDownload,
  SAVE_ITEM,
} from './helpers'

// the first conversion on a page downloads the Calc module (about 29 MB compressed)
test.setTimeout(180_000)
const SLOW = 170_000

const MIME = {
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
} as const
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test.beforeEach(async ({ page, request }) => {
  test.skip(!(await converterManifest(request)), 'built without GLADOFFICE_CONVERT_DIR')
  // conversions outlast the default action and expect timeouts
  page.setDefaultTimeout(SLOW)
  await fallbackFileApis(page)
  await page.goto('/')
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
    // the file itself: the tab names the file it saves back to
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
      `styled-workbook.${format}`,
    )
    await expectStyled(frame)
    // Save As offers xlsx besides the file's own format
    const saved = await saveDownload(page, info, `styled-${format}.xlsx`, 'xlsx')
    expect(saved.download.suggestedFilename()).toBe('styled-workbook.xlsx')
    const styles = await (await JSZip.loadAsync(saved.bytes)).file('xl/styles.xml')!.async('string')
    expect(styles).toMatch(/<b(\s+val="(true|1)")?\s*\/>/)
    expect(styles).toMatch(/patternType="solid"[^]*?FFFF00/i)
    expect(errors).toEqual([])
  })

test('an xls with macros says on its own type that the macros are not saved', async ({ page }) => {
  // docs/spec/conversions.md, 11, A legacy file with macros: the styled workbook with a VBA
  // project's storage, as Excel keeps it
  const workbook = CFB.read(
    await readFile(resolve(repoRoot, 'fixtures/generated/styled-workbook.xls')),
    { type: 'buffer' },
  )
  CFB.utils.cfb_add(workbook, '_VBA_PROJECT_CUR/VBA/_VBA_PROJECT', new Uint8Array([0xcc, 0x61]))
  const bytes = Buffer.from(CFB.write(workbook, { type: 'buffer' }) as Uint8Array)
  await dropFile(page, 'Macros.xls', bytes, MIME.xls)
  const frame = await sheets(page)
  await expectStyled(frame)
  await typeInto(page, frame, 'D1', 'Edited')
  // Save as type starts on the file's own type and says what it cannot keep (the first
  // Save being a Save As is the bridge's unit test: a dropped file always downloads here)
  const next = page.waitForEvent('download')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Save As/ }).click()
  const chooser = page.locator('#save-format-dialog')
  await expect(chooser).toBeVisible()
  await expect(chooser).toContainText('Macros are not saved in this format.')
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toBe('Macros.xls')
  await expectFormat('xls', await readFile(await download.path()))
})

test('Save As xls writes an Excel 97 copy that opens on its own', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await dropFixture(page, 'ods')
  const chooser = page.locator('#save-format-dialog')
  const saved = await saveDownload(page, info, 'styled.xls', 'xls')
  expect(saved.download.suggestedFilename()).toBe('styled-workbook.xls')
  expect([...saved.bytes.subarray(0, 8)]).toEqual(OLE2)
  await expect(chooser).toBeHidden()
  // a copy: the tab keeps its ods (docs/spec/shell.md, Save as type)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).not.toHaveText(
    'styled-workbook.xls',
  )
  // and the saved file opens on its own
  await closeActive(page)
  await dropFile(page, 'Reopened.xls', saved.bytes, MIME.xls)
  const frame = await sheets(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('Reopened.xls')
  await expectStyled(frame)
  expect(errors).toEqual([])
})

/** Types `value` into `ref` and commits it. */
async function typeInto(page: Page, frame: FrameLocator, ref: string, value: string) {
  await frame.locator('body').evaluate((_, at) => {
    type Api = {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(range: string): unknown }
        setActiveRange(range: unknown): void
      }
    }
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: Api } }).__gladofficeDebug
      ?.univerAPI
    if (!api) throw new Error('Workbook is not ready')
    const book = api.getActiveWorkbook()
    book.setActiveRange(book.getActiveSheet().getRange(at))
  }, ref)
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await cell(frame, ref))?.value).toBe(value)
}

/** The bytes are a file of that format, whatever their content. */
async function expectFormat(format: 'xls' | 'ods', bytes: Buffer) {
  if (format === 'xls') expect([...bytes.subarray(0, 8)]).toEqual(OLE2)
  else expect(await (await JSZip.loadAsync(bytes)).file('mimetype')!.async('string')).toBe(MIME.ods)
}

for (const format of ['xls', 'ods'] as const)
  test(`an ${format} edited and saved stays an ${format} and reopens with the edit`, async ({
    page,
  }, info) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const frame = await dropFixture(page, format)
    await expectStyled(frame)
    await typeInto(page, frame, 'D1', 'Edited')
    await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)
    // Save (not Save As): the file's own format, under its own name
    const next = page.waitForEvent('download')
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: SAVE_ITEM }).click()
    const download = await next
    expect(download.suggestedFilename()).toBe(`styled-workbook.${format}`)
    const path = info.outputPath(`saved.${format}`)
    await download.saveAs(path)
    const saved = await readFile(path)
    await expectFormat(format, saved)
    await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveClass(/is-dirty/)
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
      `styled-workbook.${format}`,
    )
    // the saved file opens on its own with its styles and the edit
    await closeActive(page)
    await dropFile(page, `Again.${format}`, saved, MIME[format])
    const again = await sheets(page)
    await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
      `Again.${format}`,
    )
    await expectStyled(again)
    expect((await cell(again, 'D1'))?.value).toBe('Edited')
    expect(errors).toEqual([])
  })
