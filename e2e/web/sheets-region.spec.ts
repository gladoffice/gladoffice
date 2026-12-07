// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

type SheetsWindow = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): {
          getRange(address: string): { getRawValue(): unknown; getDisplayValue(): string }
        }
        setActiveRange(range: unknown): void
      }
    }
  }
}

test('a date and a decimal typed in Germany are read as Germany writes them', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.region', 'DE'))
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  const read = (address: string) =>
    frame.locator('body').evaluate((_, ref) => {
      const range = (window as SheetsWindow).__gladofficeDebug?.univerAPI
        ?.getActiveWorkbook()
        .getActiveSheet()
        .getRange(ref)
      return range ? [range.getRawValue(), range.getDisplayValue()] : null
    }, address)
  const select = (address: string) =>
    frame.locator('body').evaluate((_, ref) => {
      const workbook = (window as SheetsWindow).__gladofficeDebug?.univerAPI?.getActiveWorkbook()
      if (!workbook) throw new Error('Workbook is not ready')
      workbook.setActiveRange(workbook.getActiveSheet().getRange(ref))
    }, address)
  await select('A1')
  await cellEditor.focus()
  await page.keyboard.type('9.3.2016')
  await page.keyboard.press('Enter')
  await page.keyboard.type('1,5')
  await page.keyboard.press('Enter')
  await page.keyboard.type('192.168.1.1')
  await page.keyboard.press('Enter')
  await expect.poll(() => read('A1')).toEqual([42438, '9.3.2016'])
  await expect.poll(() => read('A2')).toEqual([1.5, '1,5'])
  await expect.poll(() => read('A3')).toEqual(['192.168.1.1', '192.168.1.1'])

  // editing shows the Region's text, and what is typed onto it is read the same way
  await select('A2')
  await cellEditor.focus()
  await page.keyboard.press('F2')
  await expect(cellEditor).toHaveText(/^\s*1,5\s*$/)
  await page.keyboard.press('End')
  await page.keyboard.type('6')
  await page.keyboard.press('Enter')
  await expect.poll(() => read('A2')).toEqual([1.56, '1,56'])
})
