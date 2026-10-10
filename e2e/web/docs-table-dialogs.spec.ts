// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { clickRibbonButton } from './docs-ribbon-helpers'

async function openTableLayout(frame: FrameLocator) {
  const tab = frame.locator('.ribbon-tabs').getByRole('tab', {
    name: 'Table Layout',
    exact: true,
  })
  await expect(tab).toBeVisible()
  if (!(await tab.evaluate((element) => element.classList.contains('active')))) await tab.click()
  await expect(tab).toHaveClass(/\bactive\b/)
}

async function openTable(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
      ['A', 'B']
        .map(
          (row) =>
            '<w:tr>' +
            [1, 2]
              .map((col) => `<w:tc><w:p><w:r><w:t>${row}${col}</w:t></w:r></w:p></w:tc>`)
              .join('') +
            '</w:tr>',
        )
        .join('') +
      '</w:tbl><w:p/>',
  })
  await dropFile(
    page,
    'Table dialogs.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const table = frame.locator('.editor-scroll .tiptap table').first()
  await expect(table).toBeVisible()
  await table.getByText('A1', { exact: true }).click()
  await openTableLayout(frame)
  return { frame, table }
}

test('Docs table dialogs edit structure and preserve undo from the Table Layout ribbon', async ({
  page,
}) => {
  const { frame, table } = await openTable(page)
  await clickRibbonButton(frame, 'Insert Cells…')
  const insert = frame.getByRole('dialog', { name: 'Insert Cells…', exact: true })
  await insert.getByRole('radio', { name: 'Insert Below', exact: true }).check()
  await insert.getByRole('spinbutton', { name: 'Count', exact: true }).fill('2')
  await insert.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(4)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(2)
  await table.getByText('A1', { exact: true }).click()
  await openTableLayout(frame)
  await clickRibbonButton(frame, 'Split Cells')
  const split = frame.getByRole('dialog', { name: 'Split Cells…', exact: true })
  await split.getByRole('spinbutton', { name: 'Number of columns', exact: true }).fill('2')
  await split.getByRole('spinbutton', { name: 'Number of rows', exact: true }).fill('2')
  await split.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(3)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(2)
  await table.getByText('A1', { exact: true }).click()
  await openTableLayout(frame)
  await clickRibbonButton(frame, 'Delete')
  await frame.getByRole('button', { name: 'Delete Cells…', exact: true }).click()
  const deletion = frame.getByRole('dialog', { name: 'Delete Cells…', exact: true })
  await deletion.getByRole('radio', { name: 'Delete entire row', exact: true }).check()
  await deletion.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(1)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(2)
})

test('Docs table properties and cell margins persist in saved DOCX', async ({ page }, testInfo) => {
  const { frame, table } = await openTable(page)
  await clickRibbonButton(frame, 'Table Properties')
  const properties = frame.getByRole('dialog', { name: 'Table Properties', exact: true })
  await properties.getByRole('tab', { name: 'Alt Text', exact: true }).click()
  await properties.getByRole('textbox', { name: 'Title', exact: true }).fill('Table caption')
  await properties
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Accessible table description')
  await properties.getByRole('button', { name: 'OK', exact: true }).click()
  await table.getByText('A1', { exact: true }).click()
  await openTableLayout(frame)
  await clickRibbonButton(frame, 'Cell Margins')
  const margins = frame.getByRole('dialog', { name: 'Table Options', exact: true })
  await margins.getByRole('textbox', { name: 'Top', exact: true }).fill('0.5 in')
  await margins.getByRole('textbox', { name: 'Left', exact: true }).fill('0.25 in')
  await margins.getByRole('button', { name: 'OK', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'table-properties.docx')
  const parsed = await parseDocx(saved.bytes)
  const model = parsed.blocks.find((block) => block.table)?.table
  expect(model).toMatchObject({
    caption: 'Table caption',
    description: 'Accessible table description',
    cellMarTwips: { top: 720, left: 360 },
  })
})
