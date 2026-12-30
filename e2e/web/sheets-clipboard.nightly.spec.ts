// SPDX-License-Identifier: Apache-2.0
// The Sheets ribbon's Clipboard group and AutoFit Column Width, whose effects live in
// Univer's UI plugin (its clipboard, format painter and column measuring), so only a
// real browser shows them. Ribbon controls are selected by their coverage id
// (data-command="ribbon.<command>", RibbonItem.svelte).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import JSZip from 'jszip'
import {
  allowClipboard,
  clipboardTestOptions,
  editor,
  fallbackFileApis,
  saveDownload,
} from './helpers'
import { gridPoint, select as activate } from './sheets-nightly-helpers'

test.use(clipboardTestOptions)

/** Runs `source` against the grid's facade (`api`); the debug hooks are on in tests. */
const facade = (frame: FrameLocator, source: string) =>
  frame.locator('body').evaluate((_, body) => {
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: unknown } })
      .__gladofficeDebug?.univerAPI
    return new Function('api', body)(api) as unknown
  }, source)

const sheet = `const sheet = api.getActiveWorkbook().getActiveSheet()`
const values = (frame: FrameLocator, a1: string) =>
  facade(frame, `${sheet}; return sheet.getRange('${a1}').getValues()`)
const bold = (frame: FrameLocator, a1: string) =>
  facade(frame, `${sheet}; return sheet.getRange('${a1}').getCellStyleData()?.bl ?? 0`)

/**
 * Selects `a1` as a user does: a click on the first cell, a Shift+click on the last. The
 * grid takes clicks a moment after it shows, so the clicks repeat until the selection lands.
 */
async function select(page: Page, frame: FrameLocator, a1: string) {
  const point = (ref: string) => {
    const [, column, row] = /^([A-Z])(\d+)$/.exec(ref)!
    return gridPoint(frame, { row: Number(row) - 1, column: column!.charCodeAt(0) - 65 })
  }
  const [start, end] = a1.split(':') as [string, string | undefined]
  const first = await point(start)
  const last = end ? await point(end) : null
  await expect(async () => {
    await page.mouse.click(first.x, first.y)
    if (last) {
      await page.keyboard.down('Shift')
      await page.mouse.click(last.x, last.y)
      await page.keyboard.up('Shift')
    }
    expect(await facade(frame, `${sheet}; return sheet.getActiveRange().getA1Notation()`)).toBe(a1)
  }).toPass()
}

/** A new sheet with A1:B1 = 1, "two" in bold. */
async function newSheet(page: Page) {
  await allowClipboard(page.context())
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await facade(
    frame,
    `${sheet}; sheet.getRange('A1:B1').setValues([[1, 'two']]); sheet.getRange('A1:B1').setFontWeight('bold')`,
  )
  // a first click away from the default A1, so later clicks on A1 are known to land
  await select(page, frame, 'C5')
  return frame
}

const ribbon = (frame: FrameLocator, command: string) =>
  frame.locator(`[data-command="ribbon.${command}"]`).first()

/** Copy or Cut, and its arrival on the system clipboard (asynchronous), where Paste reads it. */
async function toClipboard(page: Page, frame: FrameLocator, command: 'copy' | 'cut') {
  await page.evaluate(() => navigator.clipboard.writeText('before'))
  await ribbon(frame, command).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('before')
}

test('Sheets ribbon Copy then Paste copies the values and formats', async ({
  page,
  browserName,
}) => {
  // Paste reads the system clipboard, which Playwright's Linux WebKit never lets a page
  // read (NotAllowedError even inside a click handler)
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  const frame = await newSheet(page)
  await select(page, frame, 'A1:B1')
  await toClipboard(page, frame, 'copy')
  await select(page, frame, 'D3')
  await ribbon(frame, 'paste').click()
  await expect.poll(() => values(frame, 'D3:E3')).toEqual([[1, 'two']])
  await expect.poll(() => bold(frame, 'E3')).toBe(1)
  // the source stays
  expect(await values(frame, 'A1:B1')).toEqual([[1, 'two']])
})

test('Sheets ribbon Cut then Paste moves the cells', async ({ page, browserName }) => {
  // Paste reads the system clipboard, which Playwright's Linux WebKit never lets a page
  // read (NotAllowedError even inside a click handler)
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  const frame = await newSheet(page)
  await select(page, frame, 'A1:B1')
  await toClipboard(page, frame, 'cut')
  await select(page, frame, 'D3')
  await ribbon(frame, 'paste').click()
  await expect.poll(() => values(frame, 'D3:E3')).toEqual([[1, 'two']])
  await expect.poll(() => values(frame, 'A1:B1')).toEqual([[null, null]])
})

// docs/spec/editors/spreadsheet.md, One undo step
test('Sheets a filtered block cut and pasted, then Undo: the same rows are hidden, also in the saved file', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName === 'webkit', "Linux WebKit's clipboard cannot be read")
  const frame = await newSheet(page)
  await facade(
    frame,
    `${sheet}; const block = sheet.getRange('A1:B5')
     block.setValues([['Qty', 'Name'], [10, 'a'], [60, 'b'], [70, 'c'], [20, 'd']])
     block.createFilter().setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['60', '70'] } })`,
  )
  const hidden = () =>
    facade(frame, `${sheet}; return sheet.getFilter()?.getFilteredOutRows() ?? null`)
  await expect.poll(hidden).toEqual([1, 4])
  // a filter calculated anew would hide this row too
  await facade(frame, `${sheet}; sheet.getRange('A3').setValue(65)`)
  await expect.poll(() => values(frame, 'A3')).toEqual([[65]])
  expect(await hidden()).toEqual([1, 4])

  await activate(frame, 'A1:B5')
  await toClipboard(page, frame, 'cut')
  await activate(frame, 'A13')
  await ribbon(frame, 'paste').click()
  await expect.poll(() => values(frame, 'A13')).toEqual([['Qty']])
  await expect.poll(() => values(frame, 'A1')).toEqual([[null]])
  await frame.locator('[data-command="quick.undo"]').click()
  await expect.poll(() => values(frame, 'A1:A5')).toEqual([['Qty'], [10], [65], [70], [20]])
  await expect.poll(hidden).toEqual([1, 4])

  const { bytes } = await saveDownload(page, testInfo, 'cut-undone.xlsx')
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  const rows = [...xml.matchAll(/<row r="(\d+)"[^>]*hidden="1"/g)].map(([, row]) => Number(row))
  expect(rows).toEqual([2, 5])
})

test('Sheets ribbon Format Painter paints the copied format once', async ({ page }) => {
  const frame = await newSheet(page)
  await facade(frame, `${sheet}; sheet.getRange('A3:A4').setValues([['x'], ['y']])`)
  await select(page, frame, 'A1')
  await ribbon(frame, 'format-painter').click()
  await select(page, frame, 'A3')
  await expect.poll(() => bold(frame, 'A3')).toBe(1)
  // one click paints once: the next selection keeps its format
  await select(page, frame, 'A4')
  await page.waitForTimeout(300)
  expect(await bold(frame, 'A4')).toBe(0)
})

test('Sheets ribbon Format Painter double-click keeps painting until Esc', async ({ page }) => {
  const frame = await newSheet(page)
  await facade(frame, `${sheet}; sheet.getRange('A3:A5').setValues([['x'], ['y'], ['z']])`)
  await select(page, frame, 'A1')
  await ribbon(frame, 'format-painter').dblclick()
  await select(page, frame, 'A3')
  await expect.poll(() => bold(frame, 'A3')).toBe(1)
  await select(page, frame, 'A4')
  await expect.poll(() => bold(frame, 'A4')).toBe(1)
  await page.keyboard.press('Escape')
  await select(page, frame, 'A5')
  await page.waitForTimeout(300)
  expect(await bold(frame, 'A5')).toBe(0)
})

test('Sheets AutoFit Column Width command sizes a full column to its longest text', async ({
  page,
}) => {
  const frame = await newSheet(page)
  const width = () => facade(frame, `${sheet}; return sheet.getColumnWidth(2)`)
  await facade(
    frame,
    `${sheet}; sheet.setColumnWidth(2, 20); sheet.getRange('C2').setValue('a rather long line of text in column C')`,
  )
  expect(await width()).toBe(20)
  // the command and full-column ranges the ribbon's autofit-col-width sends
  // (apps/sheets/tests/ribbon-home-edit.test.ts checks the dispatcher sends exactly this)
  await facade(
    frame,
    `${sheet}; return api.executeCommand('sheet.command.set-col-auto-width', {
      ranges: [{ startRow: 0, endRow: sheet.getMaxRows() - 1, startColumn: 2, endColumn: 2 }],
    })`,
  )
  await expect.poll(width).toBeGreaterThan(100)
  await facade(frame, 'return api.undo()')
  await expect.poll(width).toBe(20)
})
