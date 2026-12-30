// SPDX-License-Identifier: Apache-2.0
// Formula text carries the cell text's `_xHHHH_` escapes (docs/spec/editors/spreadsheet.md,
// Escapes in formula text): the readers decode them, so the writer encodes every formula.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import {
  applyCellEditsToXlsx,
  applyPlanToXlsx,
  readBasicWorkbook,
} from '../src/gateway/xlsx-gateway'
import { sheetCsvToXlsxBuffer } from '../src/glad/csv-import'

const SHEET = 'xl/worksheets/sheet1.xml'
const STORED = '<f>"_x005F_x0041_"&amp;"_x000D_"</f>'
const READ = '="_x0041_"&"\r"'

async function workbook(row: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await sheetCsvToXlsxBuffer('x'))
  const xml = await zip.file(SHEET)!.async('string')
  zip.file(SHEET, xml.replace(/<sheetData>[^]*<\/sheetData>/, `<sheetData>${row}</sheetData>`))
  return zip.generateAsync({ type: 'nodebuffer' })
}

const sheetOf = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file(SHEET)!.async('string')

it('a formula keeps a literal escape through a save', async () => {
  const source = await workbook('<row r="1"><c r="A1"><v>1</v></c></row>')
  const { sheetNamesById } = await readBasicWorkbook(source)
  const sheetName = Object.values(sheetNamesById)[0]!
  const saved = await applyCellEditsToXlsx(source, [
    { sheetName, row: 0, column: 1, writeValue: true, cell: { value: null, formula: READ } },
  ])
  expect(await sheetOf(saved.buffer)).toContain(STORED)
})

it('the snapshot reader decodes formula escapes, so a plan writes them back once', async () => {
  const source = await workbook(`<row r="1"><c r="A1">${STORED}</c><c r="B1"><v>1</v></c></row>`)
  const { snapshot, sheetNamesById } = await readBasicWorkbook(source)
  const { id: sheetId, cells } = snapshot.sheets[0]!
  const before = cells['A1']!
  expect(before).toEqual({ value: null, formula: READ })
  const saved = await applyPlanToXlsx(
    source,
    {
      transactionId: 't',
      baseRevision: 0,
      cellChanges: [{ sheetId, address: 'A1', before, after: before }],
      sheetRenames: [],
      structuralChanges: [],
      formatChanges: [],
      warnings: [],
    },
    sheetNamesById,
  )
  expect(await sheetOf(saved.buffer)).toContain(STORED)
})
