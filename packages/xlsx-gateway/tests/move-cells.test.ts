// SPDX-License-Identifier: Apache-2.0
// Cells that move by themselves, in the file (docs/spec/editors/spreadsheet.md, Moved references).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  createBufferEntrySource,
  planCellEditsToXlsx,
  type SheetStructuralOps,
  type SheetTableAddition,
} from '../src/gateway/xlsx-gateway'
import type { SheetEditPlan } from '../src/gateway/xlsx-sheets'
import type { StructuralOp } from '../src/gateway/xlsx-structure'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const TYPES = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

type Sheets = Readonly<Record<string, string>>

/** A workbook of these sheets, each given as the inside of its sheetData. */
async function workbook(sheets: Sheets, names = '', after: Sheets = {}): Promise<Buffer> {
  const zip = new JSZip()
  const entries = Object.entries(sheets)
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPES}.sheet.main+xml"/>${entries.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPES}.worksheet+xml"/>`).join('')}</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${entries.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names === '' ? '' : `<definedNames>${names}</definedNames>`}</workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${PACKAGE}/relationships">${entries.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  )
  entries.forEach(([name, data], i) =>
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet xmlns="${MAIN}"><sheetData>${data}</sheetData>${after[name] ?? ''}</worksheet>`,
    ),
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

interface Saved {
  /** each sheet's cells by address, as their elements without the address */
  readonly cells: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly xml: Readonly<Record<string, string>>
  readonly book: string
}

async function save(
  file: Buffer,
  ops: readonly SheetStructuralOps[],
  plan?: Partial<SheetEditPlan>,
  tables: readonly SheetTableAddition[] = [],
): Promise<Saved> {
  const source = await createBufferEntrySource(file)
  const { replaced, added } = await planCellEditsToXlsx(
    source,
    [],
    ops,
    [],
    plan && {
      renames: [],
      additions: [],
      removals: [],
      hiddenChanges: [],
      orderChanged: false,
      order: [],
      ...plan,
    },
    [],
    [],
    [],
    [],
    [],
    null,
    [],
    [],
    [],
    tables,
  )
  const read = async (path: string) =>
    replaced.get(path) ?? added.get(path) ?? (await source.readText(path))
  const book = await read('xl/workbook.xml')
  const rels = await read('xl/_rels/workbook.xml.rels')
  const xml: Record<string, string> = {}
  const cells: Record<string, Record<string, string>> = {}
  for (const [, name, id] of book.matchAll(/<sheet name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const target = rels.match(new RegExp(`<Relationship[^>]*Id="${id}"[^>]*>`))![0]
    const text = await read(`xl/${/Target="([^"]+)"/.exec(target)![1]!.replace(/^\/xl\//, '')}`)
    xml[name!] = text
    cells[name!] = Object.fromEntries(
      [...text.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/g)].map(
        ([, address, attributes, inside = '']) => [address!, `${attributes}|${inside}`],
      ),
    )
  }
  return { cells, xml, book }
}

const area = (
  startRow: number,
  startColumn: number,
  endRow = startRow,
  endColumn = startColumn,
) => ({
  startRow,
  startColumn,
  endRow,
  endColumn,
})
const on = (sheetName: string, ...ops: StructuralOp[]): SheetStructuralOps => ({ sheetName, ops })

describe('a block of cells moved in the file', () => {
  it('takes each cell as the file wrote it, and every formula follows', async () => {
    const file = await workbook(
      {
        Data:
          '<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="3" cm="1" x="9"><f t="array" ref="B1">_xlfn.UNIQUE(A1:A1)</f><v>1</v></c></row>' +
          '<row r="2"><c r="A2" t="inlineStr"><is><r><t>rich</t></r></is></c><c r="C2"><f>B1+A2</f><v>1</v></c></row>',
        Report: '<row r="1"><c r="A1"><f>Data!B1*2</f><v>2</v></c></row>',
      },
      '<definedName name="total">Data!$B$1</definedName>',
      { Data: '<hyperlinks><hyperlink ref="B1" location="Report!A1"/></hyperlinks>' },
    )
    const { cells, xml, book } = await save(file, [
      on('Data', { kind: 'move-range', from: area(0, 1), to: area(3, 4) }),
    ])
    expect(cells['Data']).toEqual({
      A1: '|<v>1</v>',
      A2: ' t="inlineStr"|<is><r><t>rich</t></r></is>',
      C2: '|<f>E4+A2</f><v>1</v>',
      E4: ' s="3" cm="1" x="9"|<f t="array" ref="E4">_xlfn.UNIQUE(A1:A1)</f><v>1</v>',
    })
    expect(cells['Report']).toEqual({ A1: '|<f>Data!E4*2</f><v>2</v>' })
    expect(book).toContain('>Data!$E$4<')
    expect(xml['Data']).toContain('<hyperlink ref="E4" location="Report!A1"/>')
  })

  it('goes to another sheet, its formulas reading the old one by name', async () => {
    const file = await workbook({
      Data: '<row r="1"><c r="A1"><v>7</v></c><c r="B1" s="2"><f>A1+C1</f><v>7</v></c><c r="C1"><f>B1</f><v>7</v></c></row>',
      Report: '<row r="2"><c r="A2"><v>0</v></c><c r="B2"><f>Data!B1+A2</f><v>7</v></c></row>',
    })
    const { cells } = await save(file, [
      on('Data', {
        kind: 'move-range',
        from: area(0, 1, 0, 2),
        to: area(1, 0, 1, 1),
        toSheet: 'Report',
      }),
    ])
    expect(cells['Data']).toEqual({ A1: '|<v>7</v>' })
    expect(cells['Report']).toEqual({
      A2: ' s="2"|<f>Data!A1+B2</f><v>7</v>',
      B2: '|<f>A2</f><v>7</v>',
    })
  })

  it("the app's cut is saved without a format that would read the sheet it left", async () => {
    const format = (formula: string) =>
      `<conditionalFormatting sqref="A1"><cfRule type="expression" priority="1"><formula>${formula}</formula></cfRule></conditionalFormatting>`
    const cell = '<row r="1"><c r="A1"><v>7</v></c></row>'
    const cut = {
      kind: 'move-range',
      from: area(0, 0),
      to: area(1, 1),
      toSheet: 'Report',
    } as const
    const own = await workbook({ Data: cell, Report: '' }, '', { Data: format('A1&gt;0') })
    expect((await save(own, [on('Data', cut)])).xml['Report']).toContain('<formula>B2&gt;0<')
    const other = await workbook({ Data: cell, Report: '' }, '', { Data: format('C1&gt;0') })
    const { xml } = await save(other, [on('Data', cut)])
    expect(xml['Report']).not.toContain('conditionalFormatting')
    expect(xml['Report']).toContain('<c r="B2"><v>7</v></c>')
    await expect(save(other, [on('Data', { ...cut, strict: true })])).rejects.toThrow(
      'conditional format',
    )
  })

  it('qualifies only names scoped to the sheet the formula leaves', async () => {
    const file = await workbook(
      {
        'Tax Data':
          '<row r="1"><c r="A1"><f>rate+Tax+RATE(12,-100,800)+Report!Rate+"Rate"</f></c></row>',
        Report: '',
      },
      '<definedName name="Rate" localSheetId="0">5</definedName><definedName name="Tax">4</definedName>',
    )
    const { cells } = await save(file, [
      on('Tax Data', {
        kind: 'move-range',
        from: area(0, 0),
        to: area(1, 1),
        toSheet: 'Report',
        locals: ['rate'],
      }),
    ])
    expect(cells['Report']!['B2']).toBe(
      `|<f>'Tax Data'!rate+Tax+RATE(12,-100,800)+Report!Rate+"Rate"</f>`,
    )
  })

  it('covers the links where it lands, also on another sheet', async () => {
    const links =
      '<hyperlinks><hyperlink ref="A2" display="x"/><hyperlink ref="A3" display="y"/></hyperlinks>'
    const cell = '<row r="1"><c r="A1"><v>7</v></c></row>'
    const file = await workbook({ Data: cell, Report: cell }, '', { Data: links, Report: links })
    const drag = { kind: 'move-range', from: area(0, 0), to: area(1, 0) } as const
    for (const op of [drag, { ...drag, toSheet: 'Report' }]) {
      const { xml } = await save(file, [on('Data', op)])
      const [kept, lost] = 'toSheet' in op ? ['Data', 'Report'] : ['Report', 'Data']
      expect(xml[kept!]).toContain(links)
      expect(xml[lost!]).toContain('<hyperlinks><hyperlink ref="A3" display="y"/></hyperlinks>')
    }
  })

  it('is saved together with a new table on its sheet, whose place is the one after it', async () => {
    const file = await workbook({
      Data: '<row r="1"><c r="A1" t="str"><v>Item</v></c></row><row r="2"><c r="A2"><v>1</v></c></row>',
    })
    const table = { area: area(3, 2, 4, 2), name: 'New', columnNames: ['Item'], bandedRows: true }
    const { cells, xml } = await save(
      file,
      [on('Data', { kind: 'move-range', from: area(0, 0, 1, 0), to: area(3, 2, 4, 2) })],
      undefined,
      [{ sheetName: 'Data', ...table }],
    )
    expect(cells['Data']).toEqual({ C4: ' t="str"|<v>Item</v>', C5: '|<v>1</v>' })
    expect(xml['Data']).toContain('<tablePart')
  })

  it('comes out of a sheet deleted afterwards, through another one', async () => {
    const file = await workbook({
      One: '<row r="1"><c r="A1" s="4"><v>5</v></c><c r="B1"><f>A1</f><v>5</v></c></row>',
      Two: '<row r="1"><c r="A1"><v>1</v></c></row>',
      Three: '<row r="1"><c r="C1"><f>One!A1+One!B1</f><v>10</v></c></row>',
    })
    const { cells } = await save(
      file,
      [
        on('One', { kind: 'move-range', from: area(0, 0), to: area(4, 4), toSheet: 'Two' }),
        on('Two', { kind: 'move-range', from: area(4, 4), to: area(0, 0), toSheet: 'Three' }),
      ],
      { removals: ['One', 'Two'], order: ['Three'], orderChanged: true },
    )
    expect(cells).toEqual({
      Three: { A1: ' s="4"|<v>5</v>', C1: '|<f>Three!A1+#REF!</f><v>10</v>' },
    })
  })

  it('is written on a copy of the receiving sheet as well, taken out of a copy of the giving one', async () => {
    const file = await workbook({
      Data: '<row r="1"><c r="A1"><v>5</v></c><c r="B1"><v>6</v></c></row>',
      Report: '<row r="1"><c r="A1"><v>1</v></c></row>',
    })
    const out = { kind: 'move-range', from: area(0, 0), to: area(1, 1), toSheet: 'Report' } as const
    const { cells } = await save(
      file,
      [
        on('Data', { ...out, into: ['Report', 'Report (2)'] }),
        on('Data (2)', { ...out, into: [] }),
      ],
      {
        additions: [
          { name: 'Report (2)', sourceSheetName: 'Report' },
          { name: 'Data (2)', sourceSheetName: 'Data' },
        ],
        order: ['Data', 'Report', 'Report (2)', 'Data (2)'],
      },
    )
    const left = { B1: '|<v>6</v>' }
    const got = { A1: '|<v>1</v>', B2: '|<v>5</v>' }
    expect(cells).toEqual({ Data: left, 'Data (2)': left, Report: got, 'Report (2)': got })
  })
})

describe('a block that went through a sheet no longer there', () => {
  const file = () =>
    workbook({
      Data: '<row r="1"><c r="A1" s="4"><v>5</v></c><c r="B1"><f>A1</f><v>5</v></c></row>',
      Report: '<row r="1"><c r="A1"><f>Data!A1</f><v>5</v></c></row>',
    })
  const passes = 'GladOffice?removed?0'
  const via = (passing: { name: string; sourceSheetName?: string }) =>
    ({ passing: [passing], order: ['Data', 'Report'] }) as const

  it('has its cells and formulas from the sheet it came from', async () => {
    const saved = await save(
      await file(),
      [
        on('Data', { kind: 'move-range', from: area(0, 0), to: area(2, 2), toSheet: passes }),
        on(passes, { kind: 'insert-rows', index: 0, count: 1 }),
        on(passes, { kind: 'move-range', from: area(3, 2), to: area(4, 4), toSheet: 'Report' }),
      ],
      via({ name: passes }),
    )
    expect(saved.cells).toEqual({
      Data: { B1: '|<f>Report!E5</f><v>5</v>' },
      Report: { A1: '|<f>Report!E5</f><v>5</v>', E5: ' s="4"|<v>5</v>' },
    })
    expect(Object.values(saved.xml).join('') + saved.book).not.toContain('GladOffice')
  })

  it('has them from a copy, whose other cells read #REF!', async () => {
    const { cells } = await save(
      await file(),
      [on(passes, { kind: 'move-range', from: area(0, 1), to: area(4, 4), toSheet: 'Report' })],
      via({ name: passes, sourceSheetName: 'Data' }),
    )
    expect(cells['Report']).toEqual({ A1: '|<f>Data!A1</f><v>5</v>', E5: '|<f>#REF!</f><v>5</v>' })
  })
})

describe('rows sorted in the file', () => {
  it('carry their cells, a formula moved like a copy and those elsewhere left alone', async () => {
    const file = await workbook({
      Data:
        '<row r="1" ht="30"><c r="A1"><v>2</v></c><c r="B1"><f t="shared" ref="B1:B2" si="0">A1*2</f><v>4</v></c><c r="D1"><f>A1</f><v>2</v></c></row>' +
        '<row r="2"><c r="A2"><v>1</v></c><c r="B2" s="5"><f t="shared" si="0"/><v>2</v></c></row>',
    })
    const { cells, xml } = await save(file, [
      on('Data', { kind: 'sort-rows', area: area(0, 0, 1, 1), rows: [1, 0] }),
    ])
    expect(cells['Data']).toEqual({
      A1: '|<v>1</v>',
      B1: ' s="5"|<f>A1*2</f><v>2</v>',
      D1: '|<f>A1</f><v>2</v>',
      A2: '|<v>2</v>',
      B2: '|<f>A2*2</f><v>4</v>',
    })
    expect(xml['Data']).toContain('<row r="1" ht="30">')
  })

  it('take the link of a cell along, one of several cells stays', async () => {
    const link = (ref: string) => `<hyperlink ref="${ref}" location="Report!A1"/>`
    const file = await workbook(
      {
        Data:
          '<row r="1"><c r="A1"><v>2</v></c><c r="B1"><v>4</v></c></row>' +
          '<row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>2</v></c></row>',
      },
      '',
      { Data: `<hyperlinks>${link('A2')}${link('B1:B2')}${link('C2')}</hyperlinks>` },
    )
    const { xml } = await save(file, [
      on('Data', { kind: 'sort-rows', area: area(0, 0, 1, 1), rows: [1, 0] }),
    ])
    expect(xml['Data']).toContain(link('A1') + link('B1:B2') + link('C2'))
  })
})

describe('cells inserted and deleted in the file', () => {
  const file = () =>
    workbook({
      Data:
        '<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="2"><v>2</v></c><c r="C1"><f>SUM(A1:A3)+B1</f><v>8</v></c></row>' +
        '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><v>9</v></c></row><row r="3"><c r="A3"><v>3</v></c></row>',
    })

  it('push the band down, the blank cells looking like those they push', async () => {
    const { cells } = await save(await file(), [
      on('Data', { kind: 'insert-cells', axis: 'row', area: area(0, 1) }),
    ])
    expect(cells['Data']).toMatchObject({
      B1: ' s="2"|',
      B2: ' s="2"|<v>2</v>',
      B3: '|<v>9</v>',
      C1: '|<f>SUM(A1:A3)+B2</f><v>8</v>',
    })
  })

  it('pull it up, a range shrinking and a lost cell reading #REF!', async () => {
    const { cells } = await save(await file(), [
      on('Data', { kind: 'delete-cells', axis: 'row', area: area(0, 0, 0, 1) }),
    ])
    expect(cells['Data']).toEqual({
      A1: '|<v>2</v>',
      B1: '|<v>9</v>',
      C1: '|<f>SUM(A1:A2)+#REF!</f><v>8</v>',
      A2: '|<v>3</v>',
    })
  })
})

describe('rows dragged in the file', () => {
  it('tear a shared formula and a range without stopping the save', async () => {
    const file = await workbook({
      Data: [1, 2, 3, 4]
        .map(
          (row) =>
            `<row r="${row}"><c r="A${row}"><v>${row}</v></c><c r="B${row}"><f t="shared" ${row === 1 ? 'ref="B1:B4" ' : ''}si="0"${row === 1 ? '>A1*2</f>' : '/>'}<v>${row * 2}</v></c>${row === 1 ? '<c r="C1"><f>SUM(A2:A3)</f><v>5</v></c>' : ''}</row>`,
        )
        .join(''),
    })
    const { cells } = await save(file, [
      on('Data', { kind: 'move-rows', index: 2, count: 1, before: 0 }),
    ])
    expect(cells['Data']).toEqual({
      A1: '|<v>3</v>',
      B1: '|<f>A1*2</f><v>6</v>',
      A2: '|<v>1</v>',
      B2: '|<f>A2*2</f><v>2</v>',
      C2: '|<f>SUM(A3:A3)</f><v>5</v>',
      A3: '|<v>2</v>',
      B3: '|<f>A3*2</f><v>4</v>',
      A4: '|<v>4</v>',
      B4: '|<f>A4*2</f><v>8</v>',
    })
  })
})
