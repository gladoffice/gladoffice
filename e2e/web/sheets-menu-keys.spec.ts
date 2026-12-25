// SPDX-License-Identifier: Apache-2.0
// The cell menu and the sheet tab menu from the keyboard alone (docs/spec/editors/spreadsheet.md,
// Menus from the keyboard). Each key waits for the state the one before it left.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import {
  api,
  fill,
  gridPoint,
  newSheet,
  select,
  selection,
  univerItem,
} from './sheets-nightly-helpers'

const grid = (frame: FrameLocator) =>
  frame.locator('[data-u-comp="editor"][id$="__INTERNAL_EDITOR__DOCS_NORMAL"]')
const tab = (frame: FrameLocator, name: string) => frame.getByRole('tab', { name, exact: true })
const values = (frame: FrameLocator, a1: string) =>
  api<unknown[][]>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getValues()`,
  )
const sheetNames = (frame: FrameLocator) =>
  api<string[]>(frame, 'return api.getActiveWorkbook().getSheets().map((s) => s.getSheetName())')

/** the menu row with the focus (Univer keeps closed menus in the page, with rows of the same names) */
const focusedRow = (frame: FrameLocator) =>
  frame.locator(':is(section.univer-popup, [data-u-context-menu-submenu]) button:focus')

/** presses `key` until the row `name` has the focus */
async function letter(page: Page, frame: FrameLocator, key: string, name: string): Promise<void> {
  for (let i = 0; i < 4 && (await focusedRow(frame).textContent()) !== name; i++)
    await page.keyboard.press(key)
  await expect(focusedRow(frame)).toHaveText(name)
}

/** opens the cell menu with `key`: its first row has the focus */
async function openMenu(page: Page, frame: FrameLocator, key: string): Promise<void> {
  await expect(grid(frame)).toBeFocused()
  await page.keyboard.press(key)
  await expect(focusedRow(frame)).toHaveText('Copy')
}

test('Sheets cell menu from the keyboard: letters, a submenu, a count and Escape', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [['top'], ['moved']])
  await select(frame, 'A2:B2')
  await openMenu(page, frame, 'Shift+F10')
  // beside the active cell, not over it
  const cell = await gridPoint(frame, { row: 1, column: 0 })
  const first = await focusedRow(frame).boundingBox()
  expect(first!.x).toBeGreaterThan(cell.x)

  await page.keyboard.press('End')
  await expect(focusedRow(frame)).toHaveText('Sort')
  await page.keyboard.press('ArrowDown')
  await expect(focusedRow(frame)).toHaveText('Copy')
  await letter(page, frame, 'i', 'Insert')
  const count = univerItem(frame, /rows above/).locator('input')
  await page.keyboard.press('ArrowRight')
  await expect(count).toBeFocused()
  // Escape closes the submenu alone, and it opens again at once
  await page.keyboard.press('Escape')
  await expect(focusedRow(frame)).toHaveText('Insert')
  await page.keyboard.press('Enter')
  await expect(count).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(focusedRow(frame)).toHaveText('Insert')
  await page.keyboard.press('Escape')
  await expect(grid(frame)).toBeFocused()
  expect(await selection(frame)).toBe('A2:B2')

  await openMenu(page, frame, 'ContextMenu')
  await letter(page, frame, 'i', 'Insert')
  await page.keyboard.press('ArrowRight')
  await expect(count).toBeFocused()
  await page.keyboard.press('3')
  await expect(count).toHaveValue('3')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => values(frame, 'A1:A5'))
    .toEqual([['top'], [null], [null], [null], ['moved']])
  await expect(grid(frame)).toBeFocused()
})

test('Sheets row and column menus open from the keyboard for whole rows and columns', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await select(frame, 'B3')
  await expect(grid(frame)).toBeFocused()
  for (const [key, item] of [
    ['Shift+Space', 'Hide Selected Row'],
    ['Control+Space', 'Hide Selected Column'],
  ] as const) {
    await page.keyboard.press(key)
    await openMenu(page, frame, 'Shift+F10')
    await expect(univerItem(frame, item)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(grid(frame)).toBeFocused()
  }
})

test('Sheets tabs from the keyboard: Shift+F6 reaches them, their menu renames and deletes', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await select(frame, 'A1')
  await expect(grid(frame)).toBeFocused()
  await page.keyboard.press('Shift+F11')
  await expect(tab(frame, 'Sheet2')).toHaveAttribute('aria-selected', 'true')
  await expect(grid(frame)).toBeFocused()
  await page.keyboard.press('Shift+F6')
  await expect(tab(frame, 'Sheet2')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(tab(frame, 'Sheet1')).toBeFocused()
  await expect(tab(frame, 'Sheet1')).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Shift+F10')
  await expect(focusedRow(frame)).toHaveText('Delete')
  await page.keyboard.press('Escape')
  await expect(tab(frame, 'Sheet1')).toBeFocused()
  await page.keyboard.press('ContextMenu')
  await expect(focusedRow(frame)).toHaveText('Delete')
  await letter(page, frame, 'r', 'Rename')
  await page.keyboard.press('Enter')
  await expect(tab(frame, 'Sheet1').locator('[contenteditable="true"]')).toBeFocused()
  await page.keyboard.type('Costs')
  await page.keyboard.press('Enter')
  await expect.poll(() => sheetNames(frame)).toEqual(['Costs', 'Sheet2'])
  await expect(tab(frame, 'Costs')).toBeFocused()

  await page.keyboard.press('Shift+F10')
  await expect(focusedRow(frame)).toHaveText('Delete')
  await page.keyboard.press('Enter')
  const ask = frame.getByRole('dialog')
  await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tab(frame, 'Costs')).toBeFocused()
  await page.keyboard.press('Shift+F10')
  await expect(focusedRow(frame)).toHaveText('Delete')
  await page.keyboard.press('Enter')
  await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(ask.getByRole('button', { name: 'OK' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => sheetNames(frame)).toEqual(['Sheet2'])
  // the tab is gone: the grid has the focus
  await expect(grid(frame)).toBeFocused()
  await page.keyboard.press('Shift+F6')
  await expect(tab(frame, 'Sheet2')).toBeFocused()
  await page.keyboard.press('Shift+F6')
  await expect(page.locator('.tab[aria-selected="true"]')).toBeFocused()
})
