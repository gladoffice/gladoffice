// SPDX-License-Identifier: Apache-2.0
// A table grows when a value is typed below or beside it (docs/spec/editors/spreadsheet.md).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { fallbackFileApis, repoRoot } from './helpers'
import { cell, openSheet } from './sheets-helpers'
import { api, select, selection } from './sheets-nightly-helpers'

test.use({ serviceWorkers: 'block', actionTimeout: 30_000 })

test('typing below and beside a table of the file grows it, and Undo keeps the text', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openSheet(page, resolve(repoRoot, 'fixtures/sheets/17-tables.xlsx'))
  await frame.getByText('Staff', { exact: true }).click()
  await expect
    .poll(() => api(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()'))
    .toBe('Staff')
  // the click left the keys with the sheet's tab
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  // what the table holds, by a formula away from it
  const count = async () => Number(await cell(frame, 'J20'))
  await select(frame, 'J20')
  await page.keyboard.type('=ROWS(StaffTbl)*100+COLUMNS(StaffTbl)')
  await page.keyboard.press('Enter')
  await expect.poll(count).toBe(605)

  await select(frame, 'A8')
  await expect.poll(() => selection(frame)).toBe('A8')
  await page.keyboard.type('Robin')
  await page.keyboard.press('Enter')
  await expect.poll(count).toBe(705)
  await select(frame, 'F1')
  await expect.poll(() => selection(frame)).toBe('F1')
  await page.keyboard.type('Office')
  await page.keyboard.press('Enter')
  await expect.poll(count).toBe(706)

  // Playwright's WebKit calls itself a Mac on Linux too, and the grid then takes only ⌘Z
  const mac = await page.evaluate(() => navigator.userAgent.includes('Mac'))
  const undo = mac ? 'Meta+z' : 'Control+z'
  await page.keyboard.press(undo)
  await expect.poll(count).toBe(705)
  expect(await cell(frame, 'F1')).toBe('Office')
  await page.keyboard.press(undo)
  await expect.poll(() => cell(frame, 'F1')).toBeFalsy()
  await page.keyboard.press(undo)
  await expect.poll(count).toBe(605)
  expect(await cell(frame, 'A8')).toBe('Robin')
})
