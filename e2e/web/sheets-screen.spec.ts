// SPDX-License-Identifier: Apache-2.0
// Sheets on screen (docs/spec/editors/spreadsheet-screen.md): Find with accents, Page Break
// Preview of a landscape file, the statistics, and Paste where the browser refuses the clipboard.
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { allowClipboard, clipboardTestOptions, editor, fallbackFileApis, openFile } from './helpers'
import { api, fill, newSheet, select } from './sheets-nightly-helpers'

test.use(clipboardTestOptions)

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** 40 rows of 15pt and 12 columns: one landscape A4 page across, two pages down. */
async function landscapeWorkbook(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Wide" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  const rows = Array.from(
    { length: 40 },
    (_, r) =>
      `<row r="${r + 1}" ht="15" customHeight="1"><c r="A${r + 1}"><v>${r % 2}</v></c><c r="L${r + 1}"><v>${r}</v></c></row>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${MAIN}"><sheetData>${rows.join('')}</sheetData><pageSetup paperSize="9" orientation="landscape"/></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('Page Break Preview shows the pages of a landscape file and follows a filter', async ({
  page,
}, testInfo) => {
  const path = testInfo.outputPath('wide.xlsx')
  await writeFile(path, await landscapeWorkbook())
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, path)
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('.status-msg')).toContainText(/Workbook fully loaded|rows available/)
  await frame.locator('[aria-label="Page break preview"]').click()
  const pages = frame.locator('.page-break-watermark')
  await expect(pages).toHaveCount(2)
  // a filter is refused until every row is loaded
  await expect
    .poll(() =>
      api<boolean>(
        frame,
        `const sheet = api.getActiveWorkbook().getActiveSheet()
         const filter = sheet.getFilter() ?? sheet.getRange('A1:L40').createFilter()
         filter?.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['1'] } })
         return sheet.getSheet().getRowVisible(2)`,
      ),
    )
    .toBe(false)
  await expect(pages).toHaveCount(1)
})

test('Find and Replace All find an accent stored as its own character', async ({ page }) => {
  const frame = await newSheet(page)
  await api(
    frame,
    `api.getActiveWorkbook().getActiveSheet().getRange('A1:A3')
       .setValues([['Cafe\\u0301 noir'], ['caf\\u00e9'], ['cafe']])`,
  )
  await frame.locator('#univer-container [contenteditable="true"]').first().focus()
  await page.keyboard.press('Control+h')
  const find = frame.locator('.find-replace-panel')
  await find.locator('[data-command="find.query"]').fill('caf\u00e9')
  await find.getByRole('button', { name: 'Find All' }).click()
  await expect(find.locator('.fr-results tbody tr')).toHaveCount(2)
  await find.locator('[data-command="find.replace-with"]').fill('tea')
  await find.getByRole('button', { name: 'Replace All' }).click()
  await expect
    .poll(() =>
      api(
        frame,
        `return api.getActiveWorkbook().getActiveSheet().getRange('A1:A3').getValues().flat()`,
      ),
    )
    .toEqual(['tea noir', 'tea', 'cafe'])
})

test('a sheet renamed quickly at its tab is not left in a drag', async ({ page }) => {
  const frame = await newSheet(page)
  // Univer's long press is half a second: this one, set at the same presses, ends after it
  const longPresses = await frame.locator('body').evaluateHandle(() => {
    const ended = { count: 0 }
    addEventListener('pointerdown', () => setTimeout(() => ended.count++, 700), true)
    return ended
  })
  const tab = frame.locator('[data-u-comp="slide-tab-bar"] [data-u-comp="slide-tab-item"]')
  await tab.dblclick()
  await expect(tab.locator('span[contenteditable="true"]')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('Costs')
  await page.keyboard.press('Enter')
  await expect
    .poll(() => api(frame, 'return api.getActiveWorkbook().getActiveSheet().getSheetName()'))
    .toBe('Costs')
  await expect.poll(() => longPresses.evaluate(({ count }) => count)).toBe(2)
  await expect(tab).toHaveText('Costs')
  await expect(tab).not.toHaveCSS('position', 'fixed')
})

test('selected numbers show Average, Count and Sum in the status bar', async ({ page }) => {
  const frame = await newSheet(page)
  await fill(frame, 'A1', [[1], [2], [3]])
  await select(frame, 'A1:A3')
  for (const text of ['Average: 2', 'Count: 3', 'Sum: 6'])
    await expect(frame.getByText(text, { exact: true })).toBeVisible()
})

test('Paste says that the browser refuses the clipboard, and pastes nothing', async ({
  page,
  context,
}) => {
  // Copy may write: a refused Copy says the same words
  await allowClipboard(context)
  const frame = await newSheet(page)
  const sheet = 'const sheet = api.getActiveWorkbook().getActiveSheet()'
  await api(frame, `${sheet}; sheet.getRange('A1').setValue('older')`)
  await select(frame, 'A1')
  await frame.locator('[data-command="ribbon.copy"]').first().click()
  await select(frame, 'B2')
  await frame.locator('body').evaluate(() => {
    navigator.clipboard.read = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await frame.locator('[data-command="ribbon.paste"]').first().click()
  await expect(frame.getByText('Please allow GladOffice to access your clipboard.')).toBeVisible()
  expect(await api(frame, `${sheet}; return sheet.getRange('B2').getValue() ?? ''`)).toBe('')
})
