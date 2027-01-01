// SPDX-License-Identifier: Apache-2.0
// Sheets keyboard commands that live on the grid (excel-shortcuts.ts, excel-jump-nav.ts,
// global-shortcuts.ts): each test presses the keys on the canvas and reads the result
// through the grid's debug API. On a Mac Ctrl is ⌘ here, but for ⌃Space. Not in WebKit:
// Univer reads Cmd as Ctrl there on every system (modKey, sheets-nightly-helpers.ts).
import { expect, test } from '@playwright/test'
import { allowClipboard, clipboardTestOptions } from './helpers'
import { api, fill, newSheet, select, selection } from './sheets-nightly-helpers'

test.use(clipboardTestOptions)

test.skip(({ browserName }) => browserName === 'webkit', 'Univer reads Cmd as Ctrl there')

const rowHidden = (frame: Parameters<typeof api>[0], row: number) =>
  api<boolean>(
    frame,
    `return !api.getActiveWorkbook().getActiveSheet().getSheet().getRowVisible(${row})`,
  )
const columnHidden = (frame: Parameters<typeof api>[0], column: number) =>
  api<boolean>(
    frame,
    `return !api.getActiveWorkbook().getActiveSheet().getSheet().getColVisible(${column})`,
  )

test('Sheets navigation keys move the selection like Excel', async ({ page }) => {
  const frame = await newSheet(page)
  // a block A1:C5 and a lone value in E10
  await fill(frame, 'A1', [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
    [1, 2, 3],
    [4, 5, 6],
  ])
  await fill(frame, 'E10', [['end']])
  await select(frame, 'B2')

  await page.keyboard.press('ControlOrMeta+End')
  await expect.poll(() => selection(frame)).toBe('E10')
  await page.keyboard.press('ControlOrMeta+Home')
  await expect.poll(() => selection(frame)).toBe('A1')

  await select(frame, 'C3')
  await page.keyboard.press('Home')
  await expect.poll(() => selection(frame)).toBe('A3')

  // Ctrl+Arrow jumps to the block edge; Ctrl+Shift+Arrow extends to it
  await select(frame, 'A1')
  await page.keyboard.press('ControlOrMeta+ArrowDown')
  await expect.poll(() => selection(frame)).toBe('A5')
  await select(frame, 'A1')
  await page.keyboard.press('ControlOrMeta+Shift+ArrowRight')
  await expect.poll(() => selection(frame)).toBe('A1:C1')

  // Ctrl+Space selects the column, Shift+Space the row
  await select(frame, 'B3')
  await page.keyboard.press('Control+Space')
  const column = await api<{ startRow: number; endRow: number; startColumn: number }>(
    frame,
    `const r = api.getActiveWorkbook().getActiveRange().getRange(); return r`,
  )
  expect(column.startColumn).toBe(1)
  expect(column.startRow).toBe(0)
  expect(column.endRow).toBe(
    (await api<number>(frame, 'return api.getActiveWorkbook().getActiveSheet().getMaxRows()')) - 1,
  )
  await select(frame, 'B3')
  await page.keyboard.press('Shift+Space')
  const row = await api<{
    startRow: number
    endRow: number
    startColumn: number
    endColumn: number
  }>(frame, 'return api.getActiveWorkbook().getActiveRange().getRange()')
  expect([row.startRow, row.endRow, row.startColumn]).toEqual([2, 2, 0])

  // PageDown moves a screen down, PageUp back
  await select(frame, 'B2')
  await page.keyboard.press('PageDown')
  const down = await api<number>(frame, 'return api.getActiveWorkbook().getActiveRange().getRow()')
  expect(down).toBeGreaterThan(5)
  await page.keyboard.press('PageUp')
  await expect
    .poll(() => api<number>(frame, 'return api.getActiveWorkbook().getActiveRange().getRow()'))
    .toBe(1)
  // Alt+PageDown / Alt+PageUp move a screen sideways in the app (page-col)
  await page.keyboard.press('Alt+PageDown')
  const right = await api<number>(
    frame,
    'return api.getActiveWorkbook().getActiveRange().getColumn()',
  )
  if (right > 1) {
    await page.keyboard.press('Alt+PageUp')
    await expect
      .poll(() => api<number>(frame, 'return api.getActiveWorkbook().getActiveRange().getColumn()'))
      .toBe(1)
  }
})

test('Sheets Ctrl+PgDn and Ctrl+PgUp step through the sheets', async ({ page }) => {
  const frame = await newSheet(page)
  await api(frame, 'api.getActiveWorkbook().insertSheet()')
  await api(frame, 'const wb = api.getActiveWorkbook(); wb.setActiveSheet(wb.getSheets()[0])')
  const active = () =>
    api<string>(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()')
  const names = await api<string[]>(
    frame,
    'return api.getActiveWorkbook().getSheets().map((s) => s.getSheetName())',
  )
  await page.keyboard.press('ControlOrMeta+PageDown')
  await expect.poll(active).toBe(names[1])
  await page.keyboard.press('ControlOrMeta+PageUp')
  await expect.poll(active).toBe(names[0])
})

test('Sheets Ctrl+9, Ctrl+0 and their Shift forms hide and show rows and columns', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await select(frame, 'B2:B3')
  await page.keyboard.press('ControlOrMeta+9')
  await expect.poll(() => rowHidden(frame, 1)).toBe(true)
  expect(await rowHidden(frame, 2)).toBe(true)
  expect(await rowHidden(frame, 0)).toBe(false)
  await select(frame, 'A1:A5')
  await page.keyboard.press('ControlOrMeta+Shift+9')
  await expect.poll(() => rowHidden(frame, 1)).toBe(false)
  expect(await rowHidden(frame, 2)).toBe(false)

  await select(frame, 'C1')
  await page.keyboard.press('ControlOrMeta+0')
  await expect.poll(() => columnHidden(frame, 2)).toBe(true)
  await select(frame, 'B1:D1')
  await page.keyboard.press('ControlOrMeta+Shift+0')
  await expect.poll(() => columnHidden(frame, 2)).toBe(false)
})

test('Sheets Ctrl+- deletes and Ctrl+Shift+= inserts whole rows at the selection', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['one'], ['two'], ['three']])
  const column = () =>
    api<unknown[]>(
      frame,
      "return api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').getValues().map((r) => r[0])",
    )
  // a whole-row selection acts without asking (insert-delete-cells.ts)
  await select(frame, 'A2')
  await page.keyboard.press('Shift+Space')
  await page.keyboard.press('ControlOrMeta+Minus')
  await expect.poll(column).toEqual(['one', 'three', null])
  await select(frame, 'A2')
  await page.keyboard.press('Shift+Space')
  await page.keyboard.press('ControlOrMeta+Shift+Equal')
  await expect.poll(column).toEqual(['one', null, 'three'])
  // a single cell asks which way to shift, in the Insert/Delete Cells dialog
  await select(frame, 'A1')
  await page.keyboard.press('ControlOrMeta+Minus')
  await expect(frame.locator('[data-command="dialog.cells"]')).toBeAttached()
})

test('Sheets Ctrl+Alt+1 resets the zoom and Ctrl+Shift+U unfolds the formula bar', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await api(frame, 'api.getActiveWorkbook().getActiveSheet().zoom(1.5)')
  await expect
    .poll(() => api<number>(frame, 'return api.getActiveWorkbook().getActiveSheet().getZoom()'))
    .toBe(1.5)
  await page.keyboard.press('Control+Alt+Digit1')
  await expect
    .poll(() => api<number>(frame, 'return api.getActiveWorkbook().getActiveSheet().getZoom()'))
    .toBe(1)

  const bar = frame.locator('[data-u-comp="formula-bar"]')
  const before = (await bar.boundingBox())!.height
  const height = async () => (await bar.boundingBox())?.height ?? NaN
  await page.keyboard.press('Control+Shift+KeyU')
  await expect.poll(height).toBeGreaterThan(before)
  await page.keyboard.press('Control+Shift+KeyU')
  await expect.poll(height).toBe(before)
})

test('Sheets Shift+F2 opens the note editor on the active cell', async ({ page }) => {
  const frame = await newSheet(page)
  await select(frame, 'B2')
  await page.keyboard.press('Shift+F2')
  // Univer's note popup opens with its text area focused
  const note = frame.locator('textarea:focus')
  await expect(note).toBeVisible()
  await page.keyboard.type('checked')
  await page.keyboard.press('Escape')
  await expect
    .poll(() =>
      api<unknown>(
        frame,
        "return api.getActiveWorkbook().getActiveSheet().getRange('B2').getNote?.()?.note ?? null",
      ),
    )
    .toBe('checked')
})

test('Sheets Ctrl+Shift+V pastes the copied values only', async ({ page, context }) => {
  await allowClipboard(context)
  const frame = await newSheet(page)
  await fill(frame, 'A1', [[2]])
  await api(
    frame,
    "api.getActiveWorkbook().getActiveSheet().getRange('B1').setValue({ f: '=A1*10' })",
  )
  await expect
    .poll(() =>
      api(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('B1').getValue()"),
    )
    .toBe(20)
  await select(frame, 'B1')
  await page.keyboard.press('ControlOrMeta+C')
  // the copy reaches the system clipboard asynchronously, and paste values reads it from there
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('20')
  await select(frame, 'D1')
  await page.keyboard.press('ControlOrMeta+Shift+V')
  await expect
    .poll(() =>
      api(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('D1').getValue()"),
    )
    .toBe(20)
  expect(
    await api(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('D1').getFormula()"),
  ).toBe('')
})

test.describe('Excel for Mac editing keys', () => {
  // Univer picks its Mac key set from the platform it reports
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
      Object.defineProperty(navigator, 'appVersion', {
        get: () => '5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      })
      Object.defineProperty(navigator, 'userAgent', {
        get: () =>
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
      })
    })
  })

  const value = (frame: Parameters<typeof api>[0], a1: string) =>
    api(frame, `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getValue()`)

  test('Ctrl+Enter commits the edit and keeps the active cell', async ({ page }) => {
    const frame = await newSheet(page)
    await select(frame, 'B2')
    await page.keyboard.press('F2')
    await page.keyboard.type('stay')
    await page.keyboard.press('Meta+Enter')
    await expect.poll(() => value(frame, 'B2')).toBe('stay')
    expect(await selection(frame)).toBe('B2')
  })

  /** A cell's text by line: a line break makes the cell rich text, one paragraph per line. */
  const lines = (frame: Parameters<typeof api>[0], a1: string) =>
    api<string[] | null>(
      frame,
      `const sheet = api.getActiveWorkbook().getActiveSheet()
       const range = sheet.getRange('${a1}')
       const cell = sheet.getSheet().getCellRaw(range.getRow(), range.getColumn())
       const text = cell?.p?.body?.dataStream
       return typeof text === 'string' ? text.replace(/\\r\\n$/, '').split('\\r') : null`,
    )

  test('Ctrl+Option+Enter and Cmd+Option+Enter break the line in the cell', async ({ page }) => {
    const frame = await newSheet(page)
    for (const [cell, chord] of [
      ['B2', 'Control+Alt+Enter'],
      ['B3', 'Meta+Alt+Enter'],
    ] as const) {
      await select(frame, cell)
      await page.keyboard.press('F2')
      await page.keyboard.type('one')
      await page.keyboard.press(chord)
      await page.keyboard.type('two')
      await page.keyboard.press('Enter')
      await expect.poll(() => lines(frame, cell)).toEqual(['one', 'two'])
    }
  })

  test('Cmd+T toggles a reference to absolute while typing a formula', async ({ page }) => {
    const frame = await newSheet(page)
    await select(frame, 'B2')
    await page.keyboard.press('F2')
    await page.keyboard.type('=A1')
    await page.keyboard.press('Meta+KeyT')
    await page.keyboard.press('Enter')
    await expect
      .poll(() =>
        api(frame, "return api.getActiveWorkbook().getActiveSheet().getRange('B2').getFormula()"),
      )
      .toBe('=$A$1')
  })
})
