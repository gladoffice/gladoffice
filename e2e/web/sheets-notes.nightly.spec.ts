// SPDX-License-Identifier: Apache-2.0
// Review › New Note and Show Notes in a real browser: the note popup is Univer's note UI.
// Ribbon buttons are found by their data-command (RibbonItem.svelte).
import { expect, test, type FrameLocator } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import JSZip from 'jszip'
import { fallbackFileApis, saveDownload } from './helpers'
import { openSheet } from './sheets-helpers'
import { api, newSheet, select } from './sheets-nightly-helpers'

const note = (frame: FrameLocator, a1: string) =>
  api<{ note: string; show?: boolean } | null>(
    frame,
    `return api.getActiveWorkbook().getActiveSheet().getRange('${a1}').getNote?.() ?? null`,
  )
const reviewTab = (frame: FrameLocator) => frame.locator('[data-command="tab.Review"]').click()

test('Sheets ribbon New Note writes a note on the active cell', async ({ page }) => {
  const frame = await newSheet(page)
  await select(frame, 'C3')
  await reviewTab(frame)
  await frame.locator('[data-command="ribbon.note-open"]').first().click()
  // Univer's note popup opens with its text area focused
  await expect(frame.locator('textarea:focus')).toBeVisible()
  await page.keyboard.type('from the ribbon')
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await note(frame, 'C3'))?.note ?? null).toBe('from the ribbon')
})

test('Sheets ribbon Show Notes pins the note at the active cell and unpins it again', async ({
  page,
}) => {
  const frame = await newSheet(page)
  await api(
    frame,
    "api.getActiveWorkbook().getActiveSheet().getRange('B2').createOrUpdateNote({ id: 'n1', row: 1, col: 1, width: 160, height: 60, note: 'pinned?' })",
  )
  await select(frame, 'B2')
  await reviewTab(frame)
  const toggle = frame.locator('[data-command="ribbon.note-show-toggle"]').first()
  await toggle.click()
  await expect.poll(async () => (await note(frame, 'B2'))?.show ?? false).toBe(true)
  await toggle.click()
  await expect.poll(async () => (await note(frame, 'B2'))?.show ?? false).toBe(false)
  expect((await note(frame, 'B2'))?.note).toBe('pinned?')
})

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
/** B2:B3 with a conditional format, a link on B2 and a note on B3 */
const markedBook = {
  '[Content_Types].xml': `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/></Types>`,
  '_rels/.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs><dxfs count="1"><dxf><font><b/></font></dxf></dxfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData><row r="2"><c r="B2"><v>5</v></c></row><row r="3"><c r="B3"><v>50</v></c></row></sheetData><conditionalFormatting sqref="B2:B3"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>10</formula></cfRule></conditionalFormatting><hyperlinks><hyperlink ref="B2" r:id="rId1"/></hyperlinks></worksheet>`,
  'xl/worksheets/_rels/sheet1.xml.rels': `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/hyperlink" Target="https://example.com/" TargetMode="External"/><Relationship Id="rId2" Type="${OFFICE}/comments" Target="../comments1.xml"/></Relationships>`,
  'xl/comments1.xml': `<comments xmlns="${MAIN}"><authors><author>Ann</author></authors><commentList><comment ref="B3" authorId="0"><text><t>check</t></text></comment></commentList></comments>`,
}

test('Sheets a moved block takes its conditional format, link and note along in the saved file', async ({
  page,
}, info) => {
  const zip = new JSZip()
  for (const [path, xml] of Object.entries(markedBook)) zip.file(path, xml)
  const book = info.outputPath('marked.xlsx')
  writeFileSync(book, await zip.generateAsync({ type: 'nodebuffer' }))
  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openSheet(page, book)
  const formatted = () =>
    api<number[]>(
      frame,
      `return api.getActiveWorkbook().getActiveSheet().getConditionalFormattingRules()
        .flatMap((rule) => rule.ranges.map((range) => range.startRow))`,
    )
  await expect.poll(formatted).toEqual([1])
  await expect.poll(async () => (await note(frame, 'B3'))?.note).toContain('check')
  await api(
    frame,
    `const area = (startRow) => ({ startRow, endRow: startRow + 1, startColumn: 1, endColumn: 1 })
     return api.executeCommand('sheet.command.move-range', { fromRange: area(1), toRange: area(6) })`,
  )
  await expect.poll(formatted).toEqual([6])
  await expect.poll(async () => (await note(frame, 'B8'))?.note).toContain('check')

  const saved = await JSZip.loadAsync((await saveDownload(page, info, 'moved.xlsx')).bytes)
  const sheet = await saved.file('xl/worksheets/sheet1.xml')!.async('string')
  expect(sheet).toMatch(/<conditionalFormatting[^>]*sqref="B7:B8"/)
  expect(sheet).toMatch(/<hyperlink [^>]*ref="B7"/)
  const [comments] = saved.file(/comments?\d+\.xml$/)
  expect(await comments!.async('string')).toMatch(/<comment [^>]*ref="B8"/)
})
