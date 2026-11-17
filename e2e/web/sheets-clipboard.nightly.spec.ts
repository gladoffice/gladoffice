// SPDX-License-Identifier: Apache-2.0
// The Sheets ribbon's Clipboard group and AutoFit Column Width, whose effects live in
// Univer's UI plugin (its clipboard, format painter and column measuring), so only a
// real browser shows them. Ribbon controls are selected by their coverage id
// (data-command="ribbon.<command>", RibbonItem.svelte).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis } from './helpers'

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

/** Selects `a1` as a user does: the cell above, then the arrow key (Shift+arrows for a range). */
async function select(page: Page, frame: FrameLocator, a1: string) {
  const [start, end] = a1.split(':') as [string, string | undefined]
  const [, column, row] = /^([A-Z]+)(\d+)$/.exec(start)!
  const above = Number(row) - 1
  await facade(frame, `${sheet}; sheet.getRange('${column}${above > 0 ? above : 1}').activate()`)
  if (above > 0) await page.keyboard.press('ArrowDown')
  if (end) {
    const [, endColumn, endRow] = /^([A-Z]+)(\d+)$/.exec(end)!
    for (let c = column!.charCodeAt(0); c < endColumn!.charCodeAt(0); c++)
      await page.keyboard.press('Shift+ArrowRight')
    for (let r = Number(row); r < Number(endRow); r++) await page.keyboard.press('Shift+ArrowDown')
  }
  await expect
    .poll(() => facade(frame, `${sheet}; return sheet.getActiveRange().getA1Notation()`))
    .toBe(a1)
}

/** A new sheet with A1:B1 = 1, "two" in bold. */
async function newSheet(page: Page) {
  await allowClipboard(page.context())
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  await facade(
    frame,
    `${sheet}; sheet.getRange('A1:B1').setValues([[1, 'two']]); sheet.getRange('A1:B1').setFontWeight('bold')`,
  )
  return frame
}

const ribbon = (frame: FrameLocator, command: string) =>
  frame.locator(`[data-command="ribbon.${command}"]`).first()

test('Sheets ribbon Copy then Paste copies the values and formats', async ({ page }) => {
  const frame = await newSheet(page)
  await select(page, frame, 'A1:B1')
  await ribbon(frame, 'copy').click()
  await select(page, frame, 'D3')
  await ribbon(frame, 'paste').click()
  await expect.poll(() => values(frame, 'D3:E3')).toEqual([[1, 'two']])
  await expect.poll(() => bold(frame, 'E3')).toBe(1)
  // the source stays
  expect(await values(frame, 'A1:B1')).toEqual([[1, 'two']])
})

test('Sheets ribbon Cut then Paste moves the cells', async ({ page }) => {
  const frame = await newSheet(page)
  await select(page, frame, 'A1:B1')
  await ribbon(frame, 'cut').click()
  await select(page, frame, 'D3')
  await ribbon(frame, 'paste').click()
  await expect.poll(() => values(frame, 'D3:E3')).toEqual([[1, 'two']])
  await expect.poll(() => values(frame, 'A1:B1')).toEqual([[null, null]])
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
