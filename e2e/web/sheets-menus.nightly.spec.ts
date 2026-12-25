// SPDX-License-Identifier: Apache-2.0
// Univer's own menus in Sheets: the cell menu, the row header menu with its count box,
// the sheet tab menu and the + button. Univer's menu items carry no id or data attribute,
// so they are picked by their English label inside Univer's popups (univerItem); results
// are read through the grid's debug API.
import { expect, test } from '@playwright/test'
import {
  api,
  fill,
  gridPoint,
  modKey,
  newSheet,
  select,
  selection,
  univerItem,
} from './sheets-nightly-helpers'

const values = (frame: Parameters<typeof api>[0], a1: string) =>
  api<unknown[][]>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getValues()`,
  )
const sheetNames = (frame: Parameters<typeof api>[0]) =>
  api<string[]>(frame, 'return api.getActiveWorkbook().getSheets().map((s) => s.getSheetName())')

test('Sheets cell menu: Clear contents empties the selection and Insert row shifts it down', async ({
  page,
  browserName,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [
    ['a', 'b'],
    ['c', 'd'],
  ])
  await select(frame, 'A1:B1')
  const cell = await gridPoint(frame, { row: 0, column: 0 })
  await page.mouse.click(cell.x, cell.y, { button: 'right' })
  await univerItem(frame, 'Clear').hover()
  await univerItem(frame, 'Clear Contents').click()
  await expect
    .poll(() => values(frame, 'A1:B2'))
    .toEqual([
      [null, null],
      ['c', 'd'],
    ])

  await select(frame, 'A2')
  const second = await gridPoint(frame, { row: 1, column: 0 })
  await page.mouse.click(second.x, second.y, { button: 'right' })
  await univerItem(frame, 'Insert').hover()
  // the item holds a count box (1 by default): click its icon, not the box
  await univerItem(frame, /rows above/).click({ position: { x: 8, y: 10 } })
  await expect
    .poll(() => values(frame, 'A2:B3'))
    .toEqual([
      [null, null],
      ['c', 'd'],
    ])
  // undo restores the row
  await page.keyboard.press(`${modKey(browserName)}+Z`)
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
  const insert = univerItem(frame, /rows above/)
  await expect(insert).toBeVisible()
  const count = insert.locator('input')
  await count.fill('3')
  await count.press('Enter')
  await expect
    .poll(() => values(frame, 'A1:A5'))
    .toEqual([['top'], [null], [null], [null], ['moved']])
})

test('Sheets row header menu: in Arabic the insert box shows its number beside + and -', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  const frame = await newSheet(page)
  const header = await gridPoint(frame, { row: 1 })
  await page.mouse.click(header.x, header.y)
  await page.mouse.click(header.x, header.y, { button: 'right' })
  const menu = frame.locator('section.univer-popup')
  await expect(menu.locator('input').first()).toBeVisible()
  // the workbench is left to right, so the number is at the box's left
  const [input, buttons] = await Promise.all([
    menu.locator('input').first().boundingBox(),
    menu.locator('[aria-label="increment"]').first().boundingBox(),
  ])
  expect(buttons!.x).toBeGreaterThan(input!.x + input!.width / 2)
})

test('Sheets row header menu: Hide hides the row and Show brings it back', async ({ page }) => {
  const frame = await newSheet(page)
  const header = await gridPoint(frame, { row: 2 })
  await page.mouse.click(header.x, header.y)
  await page.mouse.click(header.x, header.y, { button: 'right' })
  await univerItem(frame, 'Hide Selected Row').click()
  const visible = () =>
    api<boolean>(
      frame,
      'return api.getActiveWorkbook().getActiveSheet().getSheet().getRowVisible(2)',
    )
  await expect.poll(visible).toBe(false)
  // rows 2 to 4 by their headers: with row 3 hidden, row 4 sits in row 3's old place
  const second = await gridPoint(frame, { row: 1 })
  const fourth = await gridPoint(frame, { row: 2 })
  await page.mouse.click(second.x, second.y)
  await page.keyboard.down('Shift')
  await page.mouse.click(fourth.x, fourth.y)
  await page.keyboard.up('Shift')
  await expect.poll(() => selection(frame)).toBe('2:4')
  await page.mouse.click(second.x, second.y, { button: 'right' })
  await univerItem(frame, 'Show Hide Row').click()
  await expect.poll(visible).toBe(true)
})

test('Sheets sheet tab menu: copy, rename and hide act on the sheet', async ({ page }) => {
  const frame = await newSheet(page)
  const tab = () => frame.locator('[data-u-comp="slide-tab-item"]').first()
  const before = await sheetNames(frame)
  expect(before).toHaveLength(1)

  await tab().click({ button: 'right' })
  await univerItem(frame, 'Copy').click()
  await expect.poll(() => sheetNames(frame)).toHaveLength(2)

  await tab().click({ button: 'right' })
  await univerItem(frame, 'Rename').click()
  // Univer makes the tab's name editable after the menu closes; keys sent before that
  // reach the grid instead
  await expect(tab().locator('span[contenteditable="true"]')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Budget')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await sheetNames(frame))[0]).toBe('Budget')

  await tab().click({ button: 'right' })
  await univerItem(frame, 'Hide').click()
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
  // Univer's sheet bar has two such buttons: + first, then the list of all sheets
  await frame.locator('[data-u-comp="sheet-bar-append-button"]').first().click()
  await expect.poll(() => sheetNames(frame)).toHaveLength(2)
  expect(await api(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()')).toBe(
    (await sheetNames(frame))[1],
  )
})
