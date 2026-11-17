// SPDX-License-Identifier: Apache-2.0
// Univer's own menus in Sheets: the cell menu, the row header menu with its count box,
// the sheet tab menu and the + button. Items are picked by the command they run
// (Univer's `data-u-command`), results read through the grid's debug API.
import { expect, test } from '@playwright/test'
import { api, fill, gridPoint, newSheet, select, univerItem } from './sheets-nightly-helpers'

test.skip(({ browserName }) => browserName !== 'chromium', 'menu wiring is engine-neutral')

const values = (frame: Parameters<typeof api>[0], a1: string) =>
  api<unknown[][]>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getValues()`,
  )
const sheetNames = (frame: Parameters<typeof api>[0]) =>
  api<string[]>(frame, 'return api.getActiveWorkbook().getSheets().map((s) => s.getSheetName())')

test('Sheets cell menu: Clear contents empties the selection and Insert row shifts it down', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [
    ['a', 'b'],
    ['c', 'd'],
  ])
  await select(frame, 'A1:B1')
  const cell = await gridPoint(frame, { row: 0, column: 0 })
  await page.mouse.click(cell.x, cell.y, { button: 'right' })
  await univerItem(frame, 'sheet.menu.clear-selection').hover()
  await univerItem(frame, 'sheet.command.clear-selection-content').click()
  await expect
    .poll(() => values(frame, 'A1:B2'))
    .toEqual([
      [null, null],
      ['c', 'd'],
    ])

  await select(frame, 'A2')
  const second = await gridPoint(frame, { row: 1, column: 0 })
  await page.mouse.click(second.x, second.y, { button: 'right' })
  await univerItem(frame, 'sheet.menu.cell-insert').hover()
  await univerItem(frame, 'sheet.command.insert-row-before').click()
  await expect
    .poll(() => values(frame, 'A2:B3'))
    .toEqual([
      [null, null],
      ['c', 'd'],
    ])
  // undo restores the row
  await page.keyboard.press('Control+Z')
  await expect.poll(() => values(frame, 'A2:B2')).toEqual([['c', 'd']])
})

test('Sheets row header menu: typing 3 in the insert box and Enter inserts three rows', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['top'], ['moved']])
  await select(frame, 'A2')
  const header = await gridPoint(frame, { row: 1 })
  await page.mouse.click(header.x, header.y)
  await page.mouse.click(header.x, header.y, { button: 'right' })
  const insert = univerItem(frame, 'sheet.command.insert-multi-rows-above')
  await expect(insert).toBeVisible()
  const count = insert.locator('input')
  await count.fill('3')
  await count.press('Enter')
  await expect
    .poll(() => values(frame, 'A1:A5'))
    .toEqual([['top'], [null], [null], [null], ['moved']])
})

test('Sheets row header menu: Hide hides the row and Show brings it back', async ({ page }) => {
  const frame = await newSheet(page)
  const header = await gridPoint(frame, { row: 2 })
  await page.mouse.click(header.x, header.y)
  await page.mouse.click(header.x, header.y, { button: 'right' })
  await univerItem(frame, 'sheet.command.hide-row-confirm').click()
  const visible = () =>
    api<boolean>(
      frame,
      'return api.getActiveWorkbook().getActiveSheet().getSheet().getRowVisible(2)',
    )
  await expect.poll(visible).toBe(false)
  await select(frame, 'A2:A4')
  const around = await gridPoint(frame, { row: 1 })
  await page.mouse.click(around.x, around.y, { button: 'right' })
  await univerItem(frame, 'sheet.command.set-selected-rows-visible').click()
  await expect.poll(visible).toBe(true)
})

test('Sheets sheet tab menu: copy, rename and hide act on the sheet', async ({ page }) => {
  const frame = await newSheet(page)
  const tab = () => frame.locator('[data-u-comp="slide-tab-item"]').first()
  const before = await sheetNames(frame)
  expect(before).toHaveLength(1)

  await tab().click({ button: 'right' })
  await univerItem(frame, 'sheet.command.copy-sheet').click()
  await expect.poll(() => sheetNames(frame)).toHaveLength(2)

  await tab().click({ button: 'right' })
  await univerItem(frame, 'sheet.operation.rename-sheet').click()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('Budget')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await sheetNames(frame))[0]).toBe('Budget')

  await tab().click({ button: 'right' })
  await univerItem(frame, 'sheet.command.set-worksheet-hide').click()
  await expect
    .poll(() =>
      api<boolean>(
        frame,
        "return api.getActiveWorkbook().getSheetByName('Budget').isSheetHidden()",
      ),
    )
    .toBe(true)
})

test('Sheets + button adds a sheet and activates it', async ({ page }) => {
  const frame = await newSheet(page)
  await frame.locator('[data-u-comp="sheet-bar-append-button"]').click()
  await expect.poll(() => sheetNames(frame)).toHaveLength(2)
  expect(await api(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()')).toBe(
    (await sheetNames(frame))[1],
  )
})
