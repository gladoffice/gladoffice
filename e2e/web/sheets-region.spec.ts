// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Region formats, Typed values and CSV files
import { expect, test, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { ribbonControl } from './sheets-nightly-helpers'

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

async function newSheet(page: Page, region: string) {
  await page.addInitScript((code) => localStorage.setItem('gladoffice.ui.region', code), region)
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
      // a format's spaces are drawn as no-break ones
      const shown = range?.getDisplayValue().replaceAll('\u00a0', ' ')
      return range ? [range.getRawValue(), shown] : null
    }, address)
  const select = async (address: string) => {
    await frame.locator('body').evaluate((_, ref) => {
      const workbook = (window as SheetsWindow).__gladofficeDebug?.univerAPI?.getActiveWorkbook()
      if (!workbook) throw new Error('Workbook is not ready')
      workbook.setActiveRange(workbook.getActiveSheet().getRange(ref))
    }, address)
    await cellEditor.focus()
  }
  const type = async (...texts: string[]) => {
    for (const text of texts) {
      await page.keyboard.type(text)
      await page.keyboard.press('Enter')
    }
  }
  const paste = (text: string, html = '') =>
    cellEditor.evaluate(
      (element, data) => {
        const transfer = new DataTransfer()
        transfer.setData('text/plain', data.text)
        if (data.html) transfer.setData('text/html', data.html)
        const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
        // set directly: Firefox ignores `clipboardData` in the event's init
        Object.defineProperty(event, 'clipboardData', { value: transfer })
        element.dispatchEvent(event)
      },
      { text, html },
    )
  return { frame, read, select, type, paste }
}

test('a date and a decimal typed in Germany are read as Germany writes them', async ({ page }) => {
  const { read, select, type } = await newSheet(page, 'DE')
  await select('A1')
  await type('9.3.2016', '1,5', '192.168.1.1')
  await expect.poll(() => read('A1')).toEqual([42438, '9.3.2016'])
  await expect.poll(() => read('A2')).toEqual([1.5, '1,5'])
  await expect.poll(() => read('A3')).toEqual(['192.168.1.1', '192.168.1.1'])

  // editing shows the Region's text, and what is typed onto it is read the same way
  await select('A2')
  await page.keyboard.press('F2')
  await page.keyboard.press('End')
  await type('6')
  await expect.poll(() => read('A2')).toEqual([1.56, '1,56'])
})

test('money, brackets and hours over 24 typed in Britain are numbers a sum counts', async ({
  page,
}) => {
  const { read, select, type } = await newSheet(page, 'GB')
  await select('A1')
  await type('£5.50', '(1,234)', '25:30', '=SUM(A1:A3)')
  await expect.poll(() => read('A1')).toEqual([5.5, '£5.50'])
  await expect.poll(async () => String((await read('A2'))?.[1]).trim()).toBe('(1,234)')
  await expect.poll(() => read('A3')).toEqual([1.0625, '25:30'])
  await expect.poll(async () => (await read('A4'))?.[0]).toBeCloseTo(-1227.4375, 6)
})

test('text pasted in Germany is read as Germany writes it', async ({ page }) => {
  const { read, select, paste } = await newSheet(page, 'DE')
  await select('A1')
  await paste('1.234\n1.234,56\n1.5.2024\n')
  await expect.poll(() => read('A1')).toEqual([1234, '1.234'])
  await expect.poll(() => read('A2')).toEqual([1234.56, '1.234,56'])
  await expect.poll(() => read('A3')).toEqual([45413, '1.5.2024'])
  await select('B1')
  await paste('1.234')
  await expect.poll(() => read('B1')).toEqual([1234, '1.234'])
  await select('C1')
  await paste('1.234', '<table><tr><td><b>1.234</b></td><td>192.168.1.1</td></tr></table>')
  await expect.poll(() => read('C1')).toEqual([1234, '1.234'])
  await expect.poll(() => read('D1')).toEqual(['192.168.1.1', '192.168.1.1'])
})

test("cells of Excel's Text columns pasted in Germany stay text", async ({ page }) => {
  const { read, select, paste } = await newSheet(page, 'DE')
  await select('A1')
  await paste(
    '1.10\t007\t1,5 kg',
    '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>td{mso-number-format:General}' +
      '.a{mso-number-format:"\\@"}.b{mso-number-format:"0\\.0\\0022 kg\\0022"}</style></head><body>' +
      '<table><tr><td class="a">1.10</td><td class="a">007</td><td class="b">1,5 kg</td></tr></table></body></html>',
  )
  await expect.poll(() => read('A1')).toEqual(['1.10', '1.10'])
  await expect.poll(() => read('B1')).toEqual(['007', '007'])
  await expect.poll(() => read('C1')).toEqual([1.5, '1,5 kg'])
})

test('Text to Columns in Germany reads the fields as Germany writes them', async ({ page }) => {
  const { frame, read, select, paste } = await newSheet(page, 'DE')
  await select('A1')
  await paste('1.234;5,50 €')
  await expect.poll(async () => (await read('A1'))?.[0]).toBe('1.234;5,50 €')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Data', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.menu:appTextToColumns')).click()
  await frame.getByRole('option', { name: 'Split by Semicolon' }).click()
  await expect.poll(() => read('A1')).toEqual([1234, '1.234'])
  await expect.poll(() => read('B1')).toEqual([5.5, '5,50 €'])
})

test('Replace in Germany leaves the number the cell shows', async ({ page }) => {
  const { frame, read, select, paste } = await newSheet(page, 'DE')
  await select('A1')
  await paste('1.234 EUR')
  await expect.poll(async () => (await read('A1'))?.[0]).toBe('1.234 EUR')
  await (await ribbonControl(frame, 'ribbon.replace')).click()
  await frame.locator('[data-command="find.query"]').fill('EUR')
  const replaceAll = frame.getByRole('button', { name: 'Replace All', exact: true })
  await expect(replaceAll).toBeEnabled()
  await replaceAll.click()
  await expect.poll(() => read('A1')).toEqual([1234, '1.234'])
})
