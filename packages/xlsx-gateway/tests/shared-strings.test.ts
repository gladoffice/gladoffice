// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { sheetCsvToXlsxBuffer } from '../src/glad/csv-import'
import { applyCellEditsToXlsx, readSheetRows, readBasicWorkbook } from '../src/gateway/xlsx-gateway'
import { parseSharedStringsXml } from '../src/gateway/xlsx-gateway'

it('inline runs exclude pronunciation guides in rows and snapshots', async () => {
  const zip = await JSZip.loadAsync(await sheetCsvToXlsxBuffer('x'))
  const sheet = 'xl/worksheets/sheet1.xml'
  zip.file(
    sheet,
    (await zip.file(sheet)!.async('string')).replace(
      /<c .*?<\/c>/,
      '<c r="A1" t="inlineStr"><is><r><t>課</t></r><r><t>題</t></r><rPh sb="0" eb="1"><r><t>カ</t></r></rPh></is></c>',
    ),
  )
  const bytes = await zip.generateAsync({ type: 'nodebuffer' })
  expect(await readSheetRows(bytes)).toEqual([['課題']])
  expect((await readBasicWorkbook(bytes)).snapshot.sheets[0]!.cells.A1?.value).toBe('課題')
})

it('an empty shared string keeps its number and a reading is no part of a text', () => {
  const items = [
    '<si/>',
    '<si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/></si>',
    '<si><r><t xml:space="preserve"/></r><r><rPr><b/></rPr><t>a &amp; b</t></r></si>',
    '<si><t/></si>',
    '<si><t>last</t></si>',
  ]
  expect(parseSharedStringsXml(`<sst>${items.join('')}</sst>`)).toEqual([
    '',
    '東京',
    'a & b',
    '',
    'last',
  ])
})

it('text edits keep only prefix and suffix guides without changing other cells', async () => {
  const zip = await JSZip.loadAsync(await sheetCsvToXlsxBuffer('x,x,x,x,x'))
  const sheet = 'xl/worksheets/sheet1.xml'
  const table = 'xl/sharedStrings.xml'
  const first = '<rPh sb="2" eb="3"><t>カ</t></rPh>'
  const last = '<rPh sb="4" eb="5"><r><t>ゴ</t></r></rPh>'
  const props = '<phoneticPr fontId="1"/>'
  const item = `<r><t>𠮷課</t></r><r><t>題語</t></r>${first}<rPh sb="3" eb="4"><t>ダイ</t></rPh>${last}${props}`
  zip.file(
    table,
    (await zip.file(table)!.async('string')).replace('<t xml:space="preserve">x</t>', item),
  )
  zip.file(
    sheet,
    (await zip.file(sheet)!.async('string')).replace(
      /<c r="B1".*?<\/c>/,
      `<c r="B1" t="inlineStr"><is>${item}</is></c>`,
    ),
  )
  const value = '𠮷課新版語'
  const edits = [{ value }, { value }, { value: 42 }, { value, formula: '=1' }].map(
    (cell, column) => ({
      sheetName: 'Sheet1',
      row: 0,
      column,
      writeValue: true,
      cell,
    }),
  )
  const { buffer } = await applyCellEditsToXlsx(
    await zip.generateAsync({ type: 'nodebuffer' }),
    edits,
  )
  const saved = await JSZip.loadAsync(buffer)
  const xml = await saved.file(sheet)!.async('string')
  expect(await readSheetRows(buffer)).toEqual([[value, value, '42', '', '𠮷課題語']])
  expect(await saved.file(table)!.async('string')).toContain(item)
  expect(xml.match(/<rPh\b.*?<\/is>/g)).toEqual(
    Array(2).fill(first + last.replace('sb="4" eb="5"', 'sb="5" eb="6"') + props + '</is>'),
  )
})
