// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { sheetCsvToXlsxBuffer } from '../src/glad/csv-import'
import { readSheetRows, readBasicWorkbook } from '../src/gateway/xlsx-gateway'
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
