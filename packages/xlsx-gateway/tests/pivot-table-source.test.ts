// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: which table a saved source names.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
  type SheetPivotAddition,
  type SheetTableAddition,
  type SheetTableEdit,
} from '../src/gateway/xlsx-gateway'
import { parsePivotDefinition } from '../src/gateway/xlsx-pivot'
import { plotsPivot } from '../src/glad/pivot-plot'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
const AREA = '<worksheetSource ref="A1:B4" sheet="Data"/>'
const NAMED = '<worksheetSource name="Sales"/>'

const rels = (...targets: [type: string, target: string][]) =>
  `<Relationships xmlns="${PACKAGE}/relationships">${targets
    .map(
      ([type, to], n) => `<Relationship Id="rId${n + 1}" Type="${OFFICE}/${type}" Target="${to}"/>`,
    )
    .join('')}</Relationships>`
const text = (cell: string, value: string) =>
  `<c r="${cell}" t="inlineStr"><is><t>${value}</t></is></c>`
const number = (cell: string, value: number) => `<c r="${cell}"><v>${value}</v></c>`

/** Table Sales over A1:B4 of Data (Item, Amount), and a cache that reads `source`. */
function book(source?: string): Buffer {
  const type = (part: string, of: string) =>
    `<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${of}+xml"/>`
  const files: Record<string, string> = {
    '[Content_Types].xml':
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="xml" ContentType="application/xml"/>` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      type('workbook.xml', 'sheet.main') +
      type('worksheets/sheet1.xml', 'worksheet') +
      type('tables/table1.xml', 'table') +
      `${type('styles.xml', 'styles')}</Types>`,
    '_rels/.rels': rels(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml':
      `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>` +
      `${source ? '<pivotCaches><pivotCache cacheId="1" r:id="rId3"/></pivotCaches>' : ''}</workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ['worksheet', 'worksheets/sheet1.xml'],
      ['styles', 'styles.xml'],
      ...(source
        ? [['pivotCacheDefinition', 'pivotCache/pivotCacheDefinition1.xml'] as [string, string]]
        : []),
    ),
    'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml':
      `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData>` +
      `<row r="1">${text('A1', 'Item')}${text('B1', 'Amount')}${text('D1', 'Item')}${text('E1', 'Amount')}</row>` +
      [31, 22, 11]
        .map((amount, n) => {
          const row = n + 2
          return `<row r="${row}">${text(`A${row}`, 'Pen')}${number(`B${row}`, amount)}</row>`
        })
        .join('') +
      '</sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>',
    'xl/worksheets/_rels/sheet1.xml.rels': rels(['table', '../tables/table1.xml']),
    'xl/tables/table1.xml': `<table xmlns="${MAIN}" id="1" name="Sales" displayName="Sales" ref="A1:B4"><autoFilter ref="A1:B4"/><tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/></tableColumns></table>`,
    ...(source ? { [CACHE]: cache(source) } : {}),
  }
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))),
  )
}
const cache = (source: string) =>
  `<pivotCacheDefinition xmlns="${MAIN}" xmlns:r="${OFFICE}"><cacheSource type="worksheet">${source}</cacheSource>` +
  '<cacheFields count="2"><cacheField name="Item"/><cacheField name="Amount"/></cacheFields></pivotCacheDefinition>'

interface Save {
  readonly edits?: SheetTableEdit[]
  readonly tables?: SheetTableAddition[]
  readonly pivots?: SheetPivotAddition[]
}
async function saved(bytes: Buffer, { edits = [], tables = [], pivots = [] }: Save) {
  const plan = await planCellEditsToXlsx(
    await createBufferEntrySource(bytes),
    [],
    [],
    [],
    undefined,
    ...([[], [], [], [], [], null, [], [], []] as const),
    tables,
    pivots,
    ...([[], [], [], [], [], null, null, [], [], []] as const),
    edits,
  )
  const files = unzipSync((await assembleWithJsZip(bytes, plan)).buffer)
  const part = (name: string) => strFromU8(files[name]!)
  return { part, source: /<worksheetSource\b[^>]*>/.exec(part(CACHE))![0] }
}

const area = (startRow: number, startColumn: number, endRow: number, endColumn: number) => ({
  startRow,
  startColumn,
  endRow,
  endColumn,
})
const sales = { sheetName: 'Data', tableName: 'Sales' }
const table = (name: string) => ({
  sheetName: 'Data',
  area: area(0, 0, 3, 1),
  name,
  columnNames: ['Item', 'Amount'],
  bandedRows: true,
})
const pivot: SheetPivotAddition = {
  sheetName: 'Data',
  sourceSheetName: 'Data',
  sourceArea: area(0, 0, 3, 1),
  location: area(0, 6, 2, 7),
  name: 'Pivot1',
  fieldNames: ['Item', 'Amount'],
  rowFieldIndices: [0],
  rowItems: ['Pen'],
  values: [{ fieldIndex: 1, agg: 'sum' }],
}

it('a source that names its table follows its new name', async () => {
  const { source } = await saved(book(NAMED), { edits: [{ ...sales, name: 'Revenue' }] })
  expect(source).toBe('<worksheetSource name="Revenue"/>')
})

it('a table turned into a range leaves its area, also when a new table takes its name', async () => {
  const edits = [{ ...sales, remove: true as const }]
  const other = { ...table('Sales'), area: area(0, 3, 3, 4) }
  for (const tables of [[], [other]])
    expect((await saved(book(NAMED), { edits, tables })).source).toBe(AREA)
  // the area it had is its source still, whatever stands there now
  expect((await saved(book(AREA), { edits, tables: [table('Costs')] })).source).toBe(AREA)
})

it('a source follows its table to other cells, not the table that takes its place', async () => {
  const edits = [{ ...sales, area: area(0, 3, 3, 4) }]
  for (const from of [AREA, NAMED])
    expect((await saved(book(from), { edits, tables: [table('Costs')] })).source).toBe(NAMED)
})

it('a source in another workbook is no table of this one', async () => {
  for (const named of ['name="Sales"', 'ref="A1:B4" sheet="Data"']) {
    const external = `<worksheetSource ${named} r:id="rId2"/>`
    const definition = parsePivotDefinition(
      `<pivotTableDefinition xmlns="${MAIN}" name="P"><location ref="G1:H3"/></pivotTableDefinition>`,
      cache(external),
    )
    expect(definition.sourceName).toBeUndefined()
    expect(definition.sourceSheet).toBe('')
    expect(definition.unsupported.join()).toContain('external')
    const edits = [{ ...sales, name: 'Revenue' }]
    expect((await saved(book(external), { edits })).source).toBe(external)
  }
})

it('a field the source has no more is read by Excel when the file opens, not saved as blanks', async () => {
  const { part } = await saved(book(), { pivots: [{ ...pivot, sourceColumns: [0, null] }] })
  expect(part(CACHE)).toContain('refreshOnLoad="1"')
  expect(part('xl/pivotCache/pivotCacheRecords1.xml')).toContain('count="0"')
  // one that is shown nowhere is not missed
  const unused = { ...pivot, sourceColumns: [0, 1, null], fieldNames: ['Item', 'Amount', 'Note'] }
  const kept = await saved(book(), { pivots: [unused] })
  expect(kept.part(CACHE)).not.toContain('refreshOnLoad')
  expect(kept.part('xl/pivotCache/pivotCacheRecords1.xml')).toContain('count="3"')
})

it('a chart plots a PivotTable with its header rows, on a sheet of any name', () => {
  const placed = {
    sheet: 'Q1! London',
    outputRef: 'F1:I6',
    firstDataRow: 2,
    firstDataCol: 1,
    totalRows: 1,
    totalColumns: 1,
  }
  const columns = (rows: string, names = ['G', 'H', 'I']) =>
    names.map((name) => `'Q1! London'!$${name}$${rows.replace(':', `:$${name}$`)}`)
  expect(plotsPivot(columns('2:6'), placed)).toBe(true)
  expect(plotsPivot(columns('3:5', ['G', 'H']), placed)).toBe(true)
  expect(plotsPivot(columns('2:6', ['F', 'G', 'H']), placed)).toBe(false)
  expect(plotsPivot(columns('2:6', ['G']), placed)).toBe(false)
  expect(plotsPivot(["'Q1! London'!#REF!"], placed)).toBe(false)
})
