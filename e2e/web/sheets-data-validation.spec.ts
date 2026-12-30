// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Data validation: the Stop dialog takes the rule's error title
// (installStopAlertTitle). It rests on Univer's reject-input-dialog id and the cell editor's
// edit location, which the unit test stubs, so a real refused entry guards it here.
import { expect, test, type Page } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { fallbackFileApis, saveDownload } from './helpers'
import { cell, openSheet } from './sheets-helpers'
import { api, newSheet, ribbonControl, select } from './sheets-nightly-helpers'

test.use({ serviceWorkers: 'block' })

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/**
 * One sheet whose A1:A5 takes 1 to 10 only, at Stop with its own title (no list: its dropdown
 * takes the Enter); `limit` is the 10, or a reference to C1, which holds it.
 */
async function workbook(limit = '10'): Promise<Buffer> {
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
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}">` +
      '<sheetData><row r="1"><c r="C1"><v>10</v></c></row></sheetData>' +
      '<dataValidations count="1"><dataValidation type="whole" allowBlank="1" showErrorMessage="1" ' +
      'errorTitle="Out of range" error="Give a whole number from 1 to 10" sqref="A1:A5">' +
      '<formula1>1</formula1>' +
      `<formula2>${limit}</formula2></dataValidation></dataValidations></worksheet>`,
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

/** The workbook open with 99 typed in A1, not yet entered. */
async function typed99(page: Page, limit?: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = test.info().outputPath('regions.xlsx')
  await writeFile(path, await workbook(limit))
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
  await expect
    .poll(() => api<boolean>(frame, 'return api.getActiveWorkbook().isCellEditing()'))
    .toBe(true)
  const dialog = frame.getByRole('dialog').filter({ hasText: 'Give a whole number from 1 to 10' })
  return { frame, dialog }
}

test("a refused entry's Stop dialog carries the rule's error title", async ({ page }) => {
  const { frame, dialog } = await typed99(page)
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Out of range')
  expect(await cell(frame, 'A1')).not.toBe(99)
})

test('an open entry its rule refuses stops the export, though the limit is in a cell', async ({
  page,
}) => {
  const { frame, dialog } = await typed99(page, '$C$1')
  const saved: string[] = []
  page.on('download', (download) => saved.push(download.suggestedFilename()))
  const exportCsv = async () => {
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export CSV/ }).click()
  }
  await exportCsv()
  await expect(dialog).toBeVisible()
  await expect.poll(() => cell(frame, 'A1')).not.toBe(99)
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toBeHidden()

  // asked again, the export has the cell as it was
  const next = page.waitForEvent('download')
  await exportCsv()
  const path = test.info().outputPath('regions.csv')
  await (await next).saveAs(path)
  expect(await readFile(path, 'utf8')).not.toContain('99')
  expect(saved).toEqual(['regions.csv'])
})

test('a dropdown list typed in the panel is saved right after Done, as Excel lists its choices', async ({
  page,
}, testInfo) => {
  const frame = await newSheet(page)
  await select(frame, 'A2:A9')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Data', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.dv-open')).click()
  await frame.getByRole('button', { name: 'Add Rule', exact: true }).click()
  const detail = frame.locator('[data-u-comp="data-validation-detail"]')
  await detail.locator('[data-u-comp="select"]').first().click()
  await frame.getByRole('menuitemradio', { name: 'Dropdown', exact: true }).click()
  const choices = detail.locator('div:has(> .draggableHandle) input')
  for (const [index, choice] of ['Pen', 'Ink', '5" pipe'].entries()) {
    await detail.getByText('Add', { exact: true }).click()
    await choices.nth(index).fill(choice)
  }
  // another kind of change within the second in which Univer waits with the choices
  await detail.getByText('Advanced options').click()
  await detail.getByText('Reject input').click()
  await detail.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(detail).toBeHidden()

  const { bytes } = await saveDownload(page, testInfo, 'choices.xlsx')
  const sheet = (await JSZip.loadAsync(bytes)).file(/xl\/worksheets\/sheet\d+\.xml/)[0]!
  expect(await sheet.async('string')).toMatch(
    /<dataValidation type="list"[^>]* sqref="A2:A9"><formula1>"Pen,Ink,5"" pipe"<\/formula1><\/dataValidation>/,
  )
})

test('the panel says that a message over 255 characters is cut', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const path = test.info().outputPath('regions.xlsx')
  await writeFile(path, await workbook())
  const frame = await openSheet(page, path)
  // at once: the ribbon answers before the grid has drawn, and the panel must not come up empty
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Data', exact: true }).click()
  await (await ribbonControl(frame, 'ribbon.dv-open')).click()
  await frame.getByText('A1:A5', { exact: true }).click()
  const detail = frame.locator('[data-u-comp="data-validation-detail"]')
  await detail.getByText('Advanced options').click()
  const message = detail.locator('input[value^="Give a whole number"]')
  await message.fill('e'.repeat(256))
  await expect(detail.getByRole('alert')).toContainText('255')
  await expect
    .poll(() =>
      api<number>(
        frame,
        'return api.getActiveWorkbook().getActiveSheet().getDataValidations()[0].rule.error.length',
      ),
    )
    .toBe(255)
})
