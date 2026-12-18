// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, CSV delimiter
import { expect, test, type FrameLocator } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { fallbackFileApis } from './helpers'
import { keepNotices, openSheet } from './sheets-helpers'

// the raw value: the grid's getValue gives a Region's display text (`1,5`)
const cell = (frame: FrameLocator, ref: string) =>
  frame.locator('body').evaluate((_, at) => {
    const debug = (
      window as Window & {
        __gladofficeDebug?: {
          univerAPI?: {
            getActiveWorkbook(): {
              getActiveSheet(): { getRange(range: string): { getRawValue(): unknown } }
            }
          }
        }
      }
    ).__gladofficeDebug
    return debug?.univerAPI?.getActiveWorkbook().getActiveSheet().getRange(at).getRawValue()
  }, ref)

test('an ambiguous CSV reopens the other way from its notice', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.region', 'DE'))
  await fallbackFileApis(page)
  await keepNotices(page)
  await page.goto('/')
  const path = info.outputPath('Preise.csv')
  await writeFile(path, '1,5\n2,25\n')
  const frame = await openSheet(page, path)
  // Germany reads one column of decimals and says how
  await expect.poll(() => cell(frame, 'A1')).toBe(1.5)
  const notice = frame.locator('.app-toast.has-action')
  await expect(notice).toContainText('Opened with commas as decimal marks.')
  await notice.locator('.app-toast-action').click()
  await expect.poll(() => cell(frame, 'B2')).toBe(25)
  expect(await cell(frame, 'A2')).toBe(2)
  // Reopen as… offers the delimiter by hand, starting at the one the tab opened with
  await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Data', exact: true }).click()
  await frame.locator('[data-command="ribbon.csv-reopen-open"]').click()
  const dialog = frame.locator('[data-command="dialog.csv-delimiter"]')
  const delimiter = dialog.getByRole('combobox', { name: 'Delimiter' })
  await expect(delimiter).toHaveText('Comma')
  await delimiter.click()
  await frame.getByRole('option', { name: 'Semicolon' }).click()
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => cell(frame, 'A2')).toBe(2.25)
  expect(await cell(frame, 'B2')).toBeNull()
})

// spreadsheet.md, CSV decimal separator
test('a semicolon CSV with comma decimals reopens with them from its notice', async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.region', 'US'))
  await fallbackFileApis(page)
  await keepNotices(page)
  await page.goto('/')
  const path = info.outputPath('Prices.csv')
  await writeFile(path, 'name;price\nTea;1,5\nCake;2,25\n')
  const frame = await openSheet(page, path)
  await expect.poll(() => cell(frame, 'B2')).toBe('1,5')
  const notice = frame.locator('.app-toast.has-action')
  await expect(notice).toContainText('commas as decimal marks')
  await notice.locator('.app-toast-action').click()
  await expect.poll(() => cell(frame, 'B2')).toBe(1.5)
  expect(await cell(frame, 'B3')).toBe(2.25)
  expect(await cell(frame, 'A2')).toBe('Tea')
})
