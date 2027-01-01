// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import {
  allowClipboard,
  clipboardTestOptions,
  dropFile,
  editor,
  fallbackFileApis,
  saveDownload,
} from './helpers'
import { clipboardCarriesHtml } from './helpers/clipboard'
import { caretKey } from './helpers/keyboard'
import { clickRibbonButton, openRibbonTab, revealRibbonControl } from './docs-ribbon-helpers'

test.use(clipboardTestOptions)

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
    'Table tabs.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs'),
    table = frame.locator('.editor-scroll .tiptap table').first()
  await expect(table).toBeVisible()
  await table.getByText('A1', { exact: true }).click()
  return { frame, table }
}
test('Docs Table Design saves selected-cell shading and borders', async ({ page }, testInfo) => {
  const { frame } = await openTable(page)
  await frame
    .locator('.ribbon-tabs')
    .getByRole('tab', { name: 'Table Design', exact: true })
    .click()
  await frame.locator('[data-table-menu="tableShading"]').click()
  await frame.locator('.gcp-standard-row [data-pos="6-0"]').click()
  await frame.getByRole('combobox', { name: 'Border Styles', exact: true }).click()
  await frame.locator('[role="option"][data-value="double"]').click()
  await frame.getByRole('combobox', { name: 'Line Weight', exact: true }).click()
  await frame.locator('[role="option"][data-value="12"]').click()
  await frame.locator('[data-table-menu="tableBorderColor"]').click()
  await frame.locator('.gcp-standard-row [data-pos="6-1"]').click()
  await frame.locator('[data-table-menu="tableBorders"]').click()
  await frame.getByRole('button', { name: 'All Borders', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'table-design.docx'),
    parsed = await parseDocx(saved.bytes)
  const model = parsed.blocks.find((block) => block.table)!.table!
  expect(model.rows[0][0].fill).toBe('C00000')
  expect(model.rows[0][0].borders?.top).toMatchObject({
    style: 'double',
    szEighths: 12,
    color: 'FF0000',
  })
  expect(model.rows[0][1].fill).toBeUndefined()
  expect(model.rows[1][0].fill).toBeUndefined()
})
test('Docs Table Layout saves structure and restores dimensions with undo', async ({
  page,
}, testInfo) => {
  const { frame, table } = await openTable(page)
  await frame
    .locator('.ribbon-tabs')
    .getByRole('tab', { name: 'Table Layout', exact: true })
    .click()
  await clickRibbonButton(frame, 'Insert Below')
  await expect(table.locator('tr')).toHaveCount(3)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(2)
  await table.getByText('A1', { exact: true }).click()
  const height = frame.getByRole('textbox', {
    name: 'Row Height',
    exact: true,
    includeHidden: true,
  })
  await revealRibbonControl(frame, height)
  await height.fill('0.5 in')
  await height.press('Enter')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  const undone = await saveDownload(page, testInfo, 'table-layout-undo.docx')
  const restored = await parseDocx(undone.bytes)
  expect(
    restored.blocks.find((block) => block.table)!.table!.rowHeightsTwips?.[0] ?? null,
  ).toBeNull()
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await clickRibbonButton(frame, 'Repeat Header Rows')
  await clickRibbonButton(frame, 'Insert Below')
  await expect(table.locator('tr')).toHaveCount(3)
  const saved = await saveDownload(page, testInfo, 'table-layout.docx'),
    parsed = await parseDocx(saved.bytes)
  const model = parsed.blocks.find((block) => block.table)!.table!
  expect(model.rows).toHaveLength(3)
  expect(model.rowHeightsTwips?.[0]).toBe(720)
  expect(model.repeatHeaderRows?.[0]).toBe(true)
})
test('Reject All restores both overwritten cells on screen and in the saved document', async ({
  page,
}, info) => {
  test.skip(
    !(await clipboardCarriesHtml(page)),
    'this browser build drops text/html from its clipboard',
  )
  await allowClipboard(page.context())
  const { frame, table } = await openTable(page)
  await openRibbonTab(frame, 'review')
  const tracking = frame.getByRole('button', { name: 'Track Changes', exact: true })
  await tracking.click()
  await expect(tracking).toHaveAttribute('aria-pressed', 'true')

  const selectRow = async (row: string) => {
    await table.getByText(row + '1', { exact: true }).hover()
    await page.mouse.down()
    await table.getByText(row + '2', { exact: true }).hover()
    await page.mouse.up()
    await expect(table.locator('.selectedCell')).toHaveText([row + '1', row + '2'])
    await expect(frame.locator('.editor-scroll .tiptap')).toBeFocused()
  }
  await selectRow('A')
  await page.keyboard.press('ControlOrMeta+c')
  await selectRow('B')
  await page.keyboard.press('ControlOrMeta+v')
  const target = table.locator('tr').nth(1)
  await expect(target.locator('.doc-ins')).toHaveText(['A1', 'A2'])
  await expect(target.locator('.doc-del')).toHaveText(['B1', 'B2'])

  await frame.getByRole('button', { name: 'Reject', exact: true }).click()
  await frame.getByRole('button', { name: 'Reject All Changes', exact: true }).click()
  const original = ['A1', 'A2', 'B1', 'B2']
  await expect(table.locator('td, th')).toHaveText(original)
  const saved = await saveDownload(page, info, 'rejected.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml']!)
  expect(xml).not.toMatch(/<w:(ins|del|delText)[ />]/)
  const cells = [...xml.matchAll(/<w:tc[ >].*?<\/w:tc>/gs)].map(([tc]) =>
    tc.replace(/<[^>]+>/g, ''),
  )
  expect(cells).toEqual(original)
})

test('clicking the table handle highlights every cell', async ({ page }) => {
  const { frame, table } = await openTable(page)
  const cellOverlay = (cell: number) =>
    table
      .locator('td, th')
      .nth(cell)
      .evaluate((el) => getComputedStyle(el, '::after').backgroundColor)
  // a dragged cell selection: the reference highlight
  const first = table.getByText('A1', { exact: true })
  const last = table.getByText('B2', { exact: true })
  await first.hover()
  await page.mouse.down()
  await last.hover()
  await page.mouse.up()
  const dragged = await cellOverlay(0)
  expect(dragged).not.toMatch(/^(rgba\(0, 0, 0, 0\)|transparent)$/)
  // a click below the table clears the cell selection
  const tableBox = (await table.boundingBox())!
  await page.mouse.click(tableBox.x + 20, tableBox.y + tableBox.height + 40)
  await expect.poll(() => cellOverlay(0)).not.toBe(dragged)
  await table.hover()
  const handle = frame.locator('.doc-table-handle')
  await expect(handle).toBeVisible()
  await handle.click()
  for (let cell = 0; cell < 4; cell++) await expect.poll(() => cellOverlay(cell)).toBe(dragged)
})

test('a line typed in a nested table is a paragraph of its own, and the comment stays on the line above', async ({
  page,
}, testInfo) => {
  await fallbackFileApis(page)
  await page.goto('/')
  const run = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
  const table = (cell: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc>${cell}</w:tc></w:tr></w:tbl>`
  const commented = `<w:commentRangeStart w:id="0"/>${run('Mine')}<w:commentRangeEnd w:id="0"/>`
  const bytes = await buildDocx({
    bodyXml: table(table(`<w:p>${commented}</w:p><w:p>${run('Last')}</w:p>`) + '<w:p/>') + '<w:p/>',
  })
  await dropFile(
    page,
    'Nested.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const line = frame
    .locator('.editor-scroll .tiptap table table')
    .getByText('Mine', { exact: true })
  await line.click()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.press('Enter')
  await page.keyboard.type('Typed')
  await expect(frame.locator('.editor-scroll .tiptap table table')).toContainText('Typed')
  const saved = await saveDownload(page, testInfo, 'nested.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml']!)
  const lines = [...xml.matchAll(/<w:p[ >](?:(?!<\/w:p>).)*<\/w:p>/gs)].map(([p]) => p)
  const holding = (text: string) => lines.filter((p) => p.includes(`>${text}<`))
  expect(holding('Mine')).toHaveLength(1)
  expect(holding('Mine')[0]).toMatch(/commentRangeStart.*Mine.*commentRangeEnd/s)
  expect(holding('Typed')).toHaveLength(1)
  expect(holding('Typed')[0]).not.toContain('comment')
  expect(xml.indexOf('Mine')).toBeLessThan(xml.indexOf('Typed'))
  expect(xml.indexOf('Typed')).toBeLessThan(xml.indexOf('Last'))
})

test('text typed after a table inserted in a cell stands below that table', async ({ page }) => {
  const { frame, table } = await openTable(page)
  await table.getByText('B2', { exact: true }).click()
  await frame.locator('[data-ribbon-tab="insert"]').click()
  await frame.locator('[data-command="insert.table"]').click()
  await frame.locator('.table-picker button').nth(11).click()
  const nested = frame.locator('.editor-scroll .doc-nested-table')
  await expect(nested).toBeVisible()
  await page.keyboard.type('Below')
  const typed = nested.locator('xpath=following-sibling::p')
  await expect(typed).toHaveText('Below')
  const bottom = await nested.evaluate((el) => el.getBoundingClientRect().bottom)
  await expect
    .poll(() =>
      typed.evaluate((el) => {
        const text = document.createRange()
        text.selectNodeContents(el)
        // its middle: some fonts' boxes stand a little over their line
        const box = text.getBoundingClientRect()
        return (box.top + box.bottom) / 2
      }),
    )
    .toBeGreaterThan(bottom)
})
