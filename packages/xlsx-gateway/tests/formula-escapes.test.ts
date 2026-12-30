// SPDX-License-Identifier: Apache-2.0
// Formula text carries the cell text's `_xHHHH_` escapes (docs/spec/editors/spreadsheet.md,
// Escapes in formula text): the reader decodes them, so the writer encodes every formula.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import {
  applyCellEditsToXlsx,
  applyPlanToXlsx,
  readBasicWorkbook,
} from '../src/gateway/xlsx-gateway'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships'

async function workbook(cells = '<row r="1"><c r="A1"><v>1</v></c></row>'): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${PACKAGE}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${PACKAGE}"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${MAIN}"><sheetData>${cells}</sheetData></worksheet>`,
  )
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }))
}

it('a formula keeps a literal escape through a save', async () => {
  const saved = await applyCellEditsToXlsx(await workbook(), [
    {
      sheetName: 'Data',
      row: 0,
      column: 1,
      writeValue: true,
      // as the reader gives it for `="_x005F_x0041_"&"_x000D_"`
      cell: { value: null, formula: '="_x0041_"&"\r"' },
    },
  ])
  const zip = await JSZip.loadAsync(saved.buffer)
  const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  expect(sheet).toContain('<f>"_x005F_x0041_"&amp;"_x000D_"</f>')
})

it('the snapshot reader decodes formula escapes, so a plan writes them back once', async () => {
  const source = await workbook(
    '<row r="1"><c r="A1"><f>"_x005F_x0041_"&amp;"_x000D_"</f></c><c r="B1"><v>1</v></c></row>',
  )
  const { snapshot, sheetNamesById } = await readBasicWorkbook(source)
  const sheetId = snapshot.sheets[0]!.id
  const before = snapshot.sheets[0]!.cells['A1']!
  expect(before).toEqual({ value: null, formula: '="_x0041_"&"\r"' })
  const mutation = await applyPlanToXlsx(
    source,
    {
      transactionId: 't',
      baseRevision: 0,
      cellChanges: [
        { sheetId, address: 'A1', before, after: before },
        { sheetId, address: 'B1', before: { value: 1 }, after: { value: 2 } },
      ],
      sheetRenames: [],
      structuralChanges: [],
      formatChanges: [],
      warnings: [],
    },
    sheetNamesById,
  )
  const zip = await JSZip.loadAsync(mutation.buffer)
  const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
  expect(sheet).toContain('<f>"_x005F_x0041_"&amp;"_x000D_"</f>')
})
