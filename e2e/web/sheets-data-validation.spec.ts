// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Data validation: the Stop dialog takes the rule's error title
// (installStopAlertTitle). It rests on Univer's reject-input-dialog id and the cell editor's
// edit location, which the unit test stubs, so a real refused entry guards it here.
import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { fallbackFileApis } from './helpers'
import { cell, openSheet } from './sheets-helpers'

test.use({ serviceWorkers: 'block' })

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** One sheet whose A1:A5 takes 1 to 10 only, at Stop with its own title (no list: its dropdown takes the Enter). */
async function workbook(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${PART}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${PART}.worksheet+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}">` +
      '<sheets><sheet name="Regions" sheetId="1" r:id="rId1"/></sheets></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData/>` +
      '<dataValidations count="1"><dataValidation type="whole" allowBlank="1" showErrorMessage="1" ' +
      'errorTitle="Out of range" error="Give a whole number from 1 to 10" sqref="A1:A5">' +
      '<formula1>1</formula1><formula2>10</formula2></dataValidation></dataValidations></worksheet>',
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

type SheetsWindow = Window & {
  __gladofficeDebug?: {
    univerAPI?: {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(address: string): unknown }
        setActiveRange(range: unknown): void
      }
    }
  }
}

test("a refused entry's Stop dialog carries the rule's error title", async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = test.info().outputPath('regions.xlsx')
  await writeFile(path, await workbook())
  const frame = await openSheet(page, path)
  const cellEditor = frame.locator('#univer-container [contenteditable="true"]').first()
  await expect(cellEditor).toBeAttached()
  await frame.locator('body').evaluate(() => {
    const workbook = (window as SheetsWindow).__gladofficeDebug?.univerAPI?.getActiveWorkbook()
    if (!workbook) throw new Error('Workbook is not ready')
    workbook.setActiveRange(workbook.getActiveSheet().getRange('A1'))
  })
  await cellEditor.focus()
  await page.keyboard.type('99')
  await page.keyboard.press('Enter')
  const dialog = frame.getByRole('dialog').filter({ hasText: 'Give a whole number from 1 to 10' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Out of range')
  expect(await cell(frame, 'A1')).not.toBe(99)
})
