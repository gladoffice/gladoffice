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
import { mayReferenceSheet } from '../src/glad/save-parts'
import { renameSheetReferencesInWorksheet } from '../src/glad/sheet-list'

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

it("a sheet renamed to a name with an escape is written escaped into a cell's formula, plain into a chart's", () => {
  const cell = (formula: string) => `<c r="A1"><f>${formula}</f></c>`
  const chart = (formula: string) => `<c:cat><c:strRef><c:f>${formula}</c:f></c:strRef></c:cat>`
  const [plain, escaped, name] = [
    'Data!A1&amp;"_x000D_"',
    'FY_x005F_x0041_!A1&amp;"_x000D_"',
    'FY_x0041_',
  ]
  expect(renameSheetReferencesInWorksheet(cell(plain!), 'Data', name!)).toBe(cell(escaped!))
  expect(renameSheetReferencesInWorksheet(cell(escaped!), name!, 'Data')).toBe(cell(plain!))
  expect(renameSheetReferencesInWorksheet(chart('Data!A1'), 'Data', name!)).toBe(
    chart(`${name}!A1`),
  )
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

it('a part too large to read whole is searched for the escaped name too', async () => {
  const holds = (xml: string) =>
    mayReferenceSheet(
      { containsText: async (_: string, text: string) => xml.includes(text) } as never,
      SHEET,
      'FY_x0041_',
    )
  expect(await holds('<f>FY_x005F_x0041_!B1</f>')).toBe(true)
  expect(await holds('<c:f>FY_x0041_!B1</c:f>')).toBe(true)
  expect(await holds('<f>Data!B1</f>')).toBe(false)
})
