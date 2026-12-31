// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Table headers: a header cell and its column's name are
// one text in the file, or Excel repairs it.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  applyCellEditsToXlsx,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '../src/gateway/xlsx-gateway'
import { renameColumnsInFormula } from '../src/glad/table-headers'
import { tablesAsCells } from '../src/glad/tables-as-cells'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const relationships = (...items: [id: string, type: string, target: string][]) =>
  `<Relationships xmlns="${PACKAGE}/relationships">${items
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`
const text = (ref: string, value: string) =>
  `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`

/** Data: table Sales over A1:C3 with a calculated column; Report: formulas that read it */
async function book(table: (xml: string) => string = (xml) => xml): Promise<Buffer> {
  const zip = new JSZip()
  const sheet = (data: string, rest = '') =>
    `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData>${data}</sheetData>${rest}</worksheet>`
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
  )
  zip.file('_rels/.rels', relationships(['rId1', 'officeDocument', 'xl/workbook.xml']))
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Report" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="Total">SUM(Sales[Amount])</definedName></definedNames></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    relationships(
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'worksheet', 'worksheets/sheet2.xml'],
    ),
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    sheet(
      `<row r="1">${text('A1', 'Item')}${text('B1', 'Amount')}${text('C1', 'Tax')}</row>` +
        '<row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>5</v></c><c r="C2"><f>Sales[[#This Row],[Amount]]*0.2</f><v>1</v></c></row>' +
        '<row r="3"><c r="A3"><v>2</v></c><c r="B3"><v>7</v></c><c r="C3"><f>Sales[[#This Row],[Amount]]*0.2</f><v>1.4</v></c></row>',
      '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
    ),
  )
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    relationships(['rId1', 'table', '../tables/table1.xml']),
  )
  zip.file(
    'xl/tables/table1.xml',
    table(
      `<table xmlns="${MAIN}" id="1" name="Sales" displayName="Sales" ref="A1:C3"><autoFilter ref="A1:C3"/><tableColumns count="3"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/><tableColumn id="3" name="Tax"><calculatedColumnFormula>Sales[[#This Row],[Amount]]*0.2</calculatedColumnFormula></tableColumn></tableColumns></table>`,
    ),
  )
  zip.file(
    'xl/worksheets/sheet2.xml',
    sheet('<row r="1"><c r="A1"><f>SUM(Sales[Amount])&amp;"Sales[Amount]"</f><v>12</v></c></row>'),
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

type Value = string | number | null
const edit = (column: number, value: Value, more = {}, row = 0) => ({
  sheetName: 'Data',
  row,
  column,
  writeValue: true,
  cell: { value },
  ...more,
})

type Ops = Parameters<typeof applyCellEditsToXlsx>[2]
async function save(source: Buffer, edits: ReturnType<typeof edit>[], ops?: Ops) {
  const zip = await JSZip.loadAsync((await applyCellEditsToXlsx(source, edits, ops)).buffer)
  const part = (path: string) => zip.file(path)!.async('string')
  const table = await part('xl/tables/table1.xml')
  const sheet = await part('xl/worksheets/sheet1.xml')
  return {
    table,
    sheet,
    report: await part('xl/worksheets/sheet2.xml'),
    workbook: await part('xl/workbook.xml'),
    names: [...table.matchAll(/<tableColumn [^>]*?name="([^"]*)"/g)].map((match) => match[1]),
    header: (ref: string) =>
      new RegExp(`<c r="${ref}"[^>]*t="inlineStr"[^>]*><is><t[^>]*>([^<]*)</t></is></c>`).exec(
        sheet,
      )?.[1],
  }
}

describe('a copy for .xls', () => {
  it('names the cells where the workbook names a table, and no text that looks like one', async () => {
    const zip = await JSZip.loadAsync(await book())
    const path = 'xl/worksheets/sheet1.xml'
    const formulas = [
      'Sales[@Amount]',
      '[@Tax]+Sales[[#This Row],[Item]:[Tax]]',
      'Sales[#All]',
      'Sales[[#Headers],[Tax]]',
      'Sales[#Totals]',
      'Sales[Gone]',
      'Other[Amount]',
      'COLUMNS(Sales)+LET(Sales,2,Sales)',
    ]
    const row = (r: number) =>
      `<row r="${r}">${formulas.map((f, i) => `<c r="${'EFGHIJKL'[i]}${r}"><f>${f}</f></c>`).join('')}</row>`
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace('</sheetData>', `${row(4)}</sheetData>`))
    const copy = await JSZip.loadAsync(
      await tablesAsCells(await zip.generateAsync({ type: 'uint8array' })),
    )
    const read = async (part: string) => (await copy.file(part)!.async('string')) ?? ''
    const sheet = await read(path)
    expect([...sheet.matchAll(/<f>([^<]*)</g)].map((match) => match[1])).toEqual([
      '$B2*0.2',
      '$B3*0.2',
      '#VALUE!',
      '[@Tax]+#VALUE!',
      '$A$1:$C$3',
      '$C$1',
      '#REF!',
      '#REF!',
      'Other[Amount]',
      'COLUMNS($A$2:$C$3)+LET(Sales,2,Sales)',
    ])
    expect(await read('xl/worksheets/sheet2.xml')).toContain(
      '<f>SUM(Data!$B$2:$B$3)&amp;"Sales[Amount]"</f>',
    )
    expect(await read('xl/workbook.xml')).toContain('>SUM(Data!$B$2:$B$3)</definedName>')
  })

  it('stays the same bytes without a table', async () => {
    const zip = await JSZip.loadAsync(await book())
    zip.remove('xl/worksheets/_rels/sheet1.xml.rels')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    expect(await tablesAsCells(bytes)).toBe(bytes)
  })
})

describe('table headers', () => {
  it('a renamed header renames the table column and every formula that names it', async () => {
    const saved = await save(await book(), [edit(1, 'Net sales')])
    expect(saved.names).toEqual(['Item', 'Net sales', 'Tax'])
    expect(saved.table).toContain(
      '<calculatedColumnFormula>Sales[[#This Row],[Net sales]]*0.2</calculatedColumnFormula>',
    )
    expect(saved.sheet.match(/<f>Sales\[\[#This Row\],\[Net sales\]\]\*0\.2<\/f>/g)).toHaveLength(2)
    expect(saved.report).toContain('<f>SUM(Sales[Net sales])&amp;"Sales[Amount]"</f>')
    expect(saved.workbook).toContain('>SUM(Sales[Net sales])</definedName>')
  })

  it('what names a deleted column of a table reads #REF!, in cells, in the table and in names', async () => {
    const ops = [{ sheetName: 'Data', ops: [{ kind: 'remove-cols', index: 1, count: 1 }] }] as Ops
    const saved = await save(await book(), [], ops)
    expect(saved.names).toEqual(['Item', 'Tax'])
    expect(saved.sheet.match(/<f>#REF!\*0\.2<\/f>/g)).toHaveLength(2)
    expect(saved.table).toContain('<calculatedColumnFormula>#REF!*0.2</calculatedColumnFormula>')
    expect(saved.report).toContain('<f>SUM(#REF!)&amp;"Sales[Amount]"</f>')
    expect(saved.workbook).toContain('>SUM(#REF!)</definedName>')
    // its name typed over another column: the formulas read that one
    const again = await save(await book(), [edit(1, 'Amount')], ops)
    expect(again.names).toEqual(['Item', 'Amount'])
    expect(again.report).toContain('SUM(Sales[Amount])')
  })

  async function ownReferences() {
    const zip = await JSZip.loadAsync(
      await book((xml) =>
        xml
          .replace('ref="A1:C3"', 'ref="A1:C3" totalsRowCount="1"')
          .replace('Sales[[#This Row],[Amount]]*0.2', '[[#This Row],[Amount]]')
          .replace(
            '</tableColumn>',
            '<totalsRowFormula>SUBTOTAL(109,[Amount])</totalsRowFormula></tableColumn>',
          ),
      ),
    )
    const path = 'xl/worksheets/sheet1.xml'
    const sheet = await zip.file(path)!.async('string')
    zip.file(
      path,
      sheet
        .replace(
          'Sales[[#This Row],[Amount]]*0.2',
          '[@Amount]+SUM([[Item]:[Amount]])+N("[Amount]")+[1]Sheet1!A1',
        )
        .replace('Sales[[#This Row],[Amount]]*0.2', 'SUBTOTAL(109,[Amount])')
        .replace('</sheetData>', '<row r="4"><c r="A4"><f>SUM([Amount])</f></c></row></sheetData>'),
    )
    return zip.generateAsync({ type: 'nodebuffer' })
  }

  it('a cut or sort names the original table only when the formula leaves it', async () => {
    const source = await ownReferences()
    const at = (column: number) => ({
      startRow: 2,
      endRow: 2,
      startColumn: column,
      endColumn: column,
    })
    const cut = (column: number) =>
      save(
        source,
        [],
        [{ sheetName: 'Data', ops: [{ kind: 'move-range', from: at(2), to: at(column) }] }],
      )
    expect((await cut(1)).sheet).toContain('<c r="B3"><f>SUBTOTAL(109,[Amount])</f>')
    expect((await cut(4)).sheet).toContain('<c r="E3"><f>SUBTOTAL(109,Sales[Amount])</f>')
    const sorted = await save(
      source,
      [],
      [
        {
          sheetName: 'Data',
          ops: [{ kind: 'sort-rows', area: { ...at(2), endRow: 3 }, rows: [3, 2] }],
        },
      ],
    )
    expect(sorted.sheet).toContain('<c r="C4"><f>SUBTOTAL(109,Sales[Amount])</f>')
  })

  it('unqualified references follow a renamed header only inside their table', async () => {
    const { sheet, table } = await save(await ownReferences(), [edit(1, 'Qty')])
    expect(sheet).toContain('<f>[@Qty]+SUM([[Item]:[Qty]])+N("[Amount]")+[1]Sheet1!A1</f>')
    expect(sheet).toContain('<f>SUBTOTAL(109,[Qty])</f>')
    expect(sheet).toContain('<f>SUM([Amount])</f>')
    expect(table).toContain(
      '<calculatedColumnFormula>[[#This Row],[Qty]]</calculatedColumnFormula>',
    )
    expect(table).toContain('<totalsRowFormula>SUBTOTAL(109,[Qty])</totalsRowFormula>')
  })

  it('unqualified references to a deleted column become #REF! only inside their table', async () => {
    const ops = [{ sheetName: 'Data', ops: [{ kind: 'remove-cols', index: 1, count: 1 }] }] as Ops
    const { sheet, table } = await save(await ownReferences(), [], ops)
    expect(sheet).toContain('<f>#REF!+SUM(#REF!)+N("[Amount]")+[1]Sheet1!A1</f>')
    expect(sheet).toContain('<f>SUBTOTAL(109,#REF!)</f>')
    expect(sheet).toContain('<f>SUM([Amount])</f>')
    expect(table).toContain('<calculatedColumnFormula>#REF!</calculatedColumnFormula>')
    expect(table).toContain('<totalsRowFormula>SUBTOTAL(109,#REF!)</totalsRowFormula>')
  })

  it('two headers that change places keep each formula on its own column', async () => {
    const saved = await save(await book(), [edit(0, 'Amount'), edit(1, 'Item')])
    expect(saved.names).toEqual(['Amount', 'Item', 'Tax'])
    expect(saved.report).toContain('SUM(Sales[Item])')
  })

  it('a header dragged over another keeps the formulas that name it, and the lost one is renamed', async () => {
    const cell = (column: number) => ({
      startRow: 0,
      endRow: 0,
      startColumn: column,
      endColumn: column,
    })
    const drag = { kind: 'move-range', from: cell(1), to: cell(0) } as const
    const ops = [{ sheetName: 'Data', ops: [drag] }]
    const saved = await save(await book(), [edit(0, 'Amount'), edit(1, null)], ops)
    expect(saved.names).toEqual(['Amount', 'Column1', 'Tax'])
    expect(saved.header('B1')).toBe('Column1')
    expect(saved.report).toContain('SUM(Sales[Amount])')
    const again = await save(await book(), [edit(0, 'Amount'), edit(1, 'Net')], ops)
    expect(again.names).toEqual(['Amount', 'Net', 'Tax'])
    expect(again.report).toContain('SUM(Sales[Amount])')
  })

  it('a value dragged onto a header names the column, also when it was not typed', async () => {
    const cell = (row: number, column: number) => ({
      startRow: row,
      endRow: row,
      startColumn: column,
      endColumn: column,
    })
    const saved = await save(
      await book(),
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'move-range', from: cell(1, 0), to: cell(0, 1) }] }],
    )
    expect(saved.names).toEqual(['Item', '1', 'Tax'])
    expect(saved.header('B1')).toBe('1')
    expect(saved.report).toContain('SUM(Sales[1])')
  })

  describe('a table on a dragged block', () => {
    const area = (startRow: number, endRow: number, startColumn: number, endColumn: number) => ({
      startRow,
      endRow,
      startColumn,
      endColumn,
    })
    const drag = (from: ReturnType<typeof area>, rows: number, columns: number) => ({
      kind: 'move-range' as const,
      from,
      to: area(
        from.startRow + rows,
        from.endRow + rows,
        from.startColumn + columns,
        from.endColumn + columns,
      ),
    })
    const headers = (row: number, column: number, names: string[]) =>
      names.map((name, at) => edit(column + at, name, {}, row))
    const sorted = (xml: string) =>
      xml.replace(
        '<autoFilter ref="A1:C3"/>',
        () =>
          '<autoFilter ref="A1:C3"><filterColumn colId="1"><top10 val="3"/></filterColumn></autoFilter>' +
          '<sortState ref="A2:C3"><sortCondition ref="B2:B3"/></sortState>',
      )

    it('goes along with its filter and its sort, and keeps its columns', async () => {
      const ops = [{ sheetName: 'Data', ops: [drag(area(0, 2, 0, 2), 4, 5)] }]
      const edits = [
        ...headers(0, 0, ['', '', '']).map((one) => ({ ...one, cell: { value: null } })),
        ...headers(4, 5, ['Item', 'Amount', 'Tax']),
      ]
      // Excel leaves the sort of a table that got shorter past its edge
      const longer = (xml: string) => sorted(xml).replace('B2:B3', () => 'B2:B9')
      const saved = await save(await book(longer), edits, ops)
      expect(saved.names).toEqual(['Item', 'Amount', 'Tax'])
      expect(saved.table).toContain(' ref="F5:H7">')
      expect(saved.table).toContain('<autoFilter ref="F5:H7"><filterColumn colId="1">')
      expect(saved.table).toContain('<sortState ref="F6:H7"><sortCondition ref="G6:G13"/>')
      expect(saved.header('A1')).toBeUndefined()
      expect(saved.report).toContain('SUM(Sales[Amount])')
    })

    it('stays when the block takes only a part of it, with its filter and its sort', async () => {
      const ops = [{ sheetName: 'Data', ops: [drag(area(0, 2, 1, 2), 0, 5)] }]
      const saved = await save(await book(sorted), headers(0, 6, ['Amount', 'Tax']), ops)
      for (const ref of ['A1:C3', 'A2:C3', 'B2:B3']) expect(saved.table).toContain(` ref="${ref}"`)
    })

    it('takes along a column inserted before', async () => {
      const insert = { kind: 'insert-cols', index: 1, count: 1 } as const
      const ops = [{ sheetName: 'Data', ops: [insert, drag(area(0, 2, 0, 3), 4, 0)] }]
      const saved = await save(await book(sorted), headers(4, 0, ['Item']), ops)
      expect(saved.table).toContain('<autoFilter ref="A5:D7"><filterColumn colId="2">')
      expect(saved.names).toEqual(['Item', 'Column1', 'Amount', 'Tax'])
      expect(saved.header('B5')).toBe('Column1')
      expect(saved.header('B1')).toBeUndefined()
    })

    it('has the header of a new column where it stands after all operations', async () => {
      const saved = await save(
        await book(),
        [],
        [
          { sheetName: 'Data', ops: [{ kind: 'insert-cols', index: 1, count: 1 }] },
          { sheetName: 'Report', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] },
          { sheetName: 'Data', ops: [{ kind: 'insert-rows', index: 0, count: 2 }] },
        ],
      )
      expect(saved.names).toEqual(['Item', 'Column1', 'Amount', 'Tax'])
      expect([saved.header('B1'), saved.header('B3')]).toEqual([undefined, 'Column1'])
    })

    it('is refused where another table stands', async () => {
      const zip = await JSZip.loadAsync(await book())
      const part = async (path: string, edit: (xml: string) => string) =>
        zip.file(path, edit(await zip.file(path)!.async('string')))
      await part('xl/worksheets/sheet1.xml', (xml) =>
        xml.replace('</tableParts>', () => '<tablePart r:id="rId2"/></tableParts>'),
      )
      await part('xl/worksheets/_rels/sheet1.xml.rels', () =>
        relationships(
          ['rId1', 'table', '../tables/table1.xml'],
          ['rId2', 'table', '../tables/table2.xml'],
        ),
      )
      zip.file(
        'xl/tables/table2.xml',
        `<table xmlns="${MAIN}" id="2" name="Costs" displayName="Costs" ref="F1:F3"><tableColumns count="1"><tableColumn id="1" name="Cost"/></tableColumns></table>`,
      )
      const source = await zip.generateAsync({ type: 'nodebuffer' })
      const ops = [{ sheetName: 'Data', ops: [drag(area(0, 2, 0, 2), 0, 4)] }]
      await expect(save(source, headers(0, 4, ['Item', 'Amount', 'Tax']), ops)).rejects.toThrow(
        'Table "Costs" would overlap another table',
      )
    })
  })

  it('an emptied header gets a ColumnN name, a duplicate one a number, as in Excel', async () => {
    const saved = await save(await book(), [edit(0, null), edit(1, 'tax')])
    expect(saved.names).toEqual(['Column1', 'tax2', 'Tax'])
    expect(saved.header('A1')).toBe('Column1')
    expect(saved.header('B1')).toBe('tax2')
  })

  it('a number or a date as header becomes the text the cell shows', async () => {
    const date = { style: { numberFormat: 'yyyy-mm-dd' } }
    const saved = await save(await book(), [edit(0, 2024), edit(1, 45292, date)])
    expect(saved.names).toEqual(['2024', '2024-01-01', 'Tax'])
    expect(saved.header('A1')).toBe('2024')
    expect(saved.header('B1')).toBe('2024-01-01')
    expect(saved.report).toContain('SUM(Sales[[2024-01-01]])')
  })

  it('a formula as header stays, with the column name it had', async () => {
    const saved = await save(await book(), [
      edit(1, null, { cell: { value: null, formula: '="Net"' } }),
    ])
    expect(saved.names[1]).toBe('Amount')
    expect(saved.sheet).toContain('<f>"Net"</f>')
  })

  it('a large sheet that names the column refuses the save instead of keeping the lost name', async () => {
    const source = await createBufferEntrySource(await book())
    const large = (needle: boolean) => ({
      ...source,
      paths: () => source.paths(),
      has: (path: string) => source.has(path),
      readText: (path: string) => source.readText(path),
      canPatch: async (path: string) => path !== 'xl/worksheets/sheet2.xml',
      containsText: async (_: string, text: string) => needle && text === 'sales[',
    })
    const plan = (needle: boolean) => planCellEditsToXlsx(large(needle), [edit(1, 'Net')])
    await expect(plan(true)).rejects.toThrow('too large to rewrite')
    await expect(plan(false)).resolves.toBeDefined()
    const ops = [{ sheetName: 'Data', ops: [{ kind: 'remove-cols', index: 0, count: 1 }] }] as Ops
    await expect(planCellEditsToXlsx(large(true), [], ops)).resolves.toBeDefined()
  })

  it('a line break is written in the column name as Excel writes it', async () => {
    const saved = await save(await book(), [edit(1, 'Net\nsales')])
    expect(saved.names[1]).toBe('Net_x000a_sales')
    expect(saved.report).toContain('SUM(Sales[[Net\nsales]])')
    const same = await save(await book((xml) => xml.replace('"Amount"', '"Net_x000a_sales"')), [
      edit(1, 'Net\nsales'),
    ])
    expect(same.report).toContain('SUM(Sales[Amount])')
  })

  it('a table with a hidden header row, and an edit below the header, keep the names', async () => {
    const hidden = (xml: string) => xml.replace(' ref="A1:C3"', ' headerRowCount="0" ref="A1:C3"')
    expect((await save(await book(hidden), [edit(1, 'First')])).names[1]).toBe('Amount')
    expect((await save(await book(), [edit(1, 'First', {}, 1)])).names[1]).toBe('Amount')
  })

  it('a table made on a copied sheet takes its headers from the copy without a cell edit', async () => {
    const source = await JSZip.loadAsync(await book())
    const path = 'xl/worksheets/sheet2.xml'
    const xml = await source.file(path)!.async('string')
    source.file(path, xml.replace('</row>', `${text('B1', 'Town')}${text('C1', 'Country')}</row>`))
    const plan = await planCellEditsToXlsx(
      await createBufferEntrySource(await source.generateAsync({ type: 'nodebuffer' })),
      [],
      [],
      [],
      {
        renames: [],
        additions: [{ name: 'Copy', sourceSheetName: 'Report' }],
        removals: [],
        order: ['Data', 'Report', 'Copy'],
      },
      ...([[], [], [], [], [], null, [], [], []] as const),
      [
        {
          sheetName: 'Copy',
          area: { startRow: 0, startColumn: 1, endRow: 2, endColumn: 2 },
          name: 'Places',
          columnNames: ['City', 'Country'],
          bandedRows: true,
        },
      ],
    )
    expect(plan.added.get('xl/tables/table2.xml')).toContain('name="Town"')
  })

  describe('of a table made in the same session', () => {
    const planned = async (edits: ReturnType<typeof edit>[]) => {
      const source = await JSZip.loadAsync(await book())
      return planCellEditsToXlsx(
        {
          paths: () =>
            Promise.resolve(Object.keys(source.files).filter((path) => !path.endsWith('/'))),
          has: (path) => Promise.resolve(source.file(path) !== null),
          readText: (path) => source.file(path)!.async('string'),
        },
        edits.map((cell) => ({ ...cell, sheetName: 'Report' })),
        ...([[], [], undefined, [], [], [], [], [], null, [], [], []] as const),
        [
          {
            sheetName: 'Report',
            area: { startRow: 0, startColumn: 5, endRow: 2, endColumn: 6 },
            name: 'Places',
            columnNames: ['Column1', 'Column2'],
            bandedRows: true,
          },
        ],
      )
    }

    it('a header typed after the table was made in the same session names its column', async () => {
      const plan = await planned([edit(5, 'Town'), edit(6, 'Column2')])
      expect([...plan.added.values()].join('')).toContain('name="Town"')
    })

    it('a formula means the header that has the name now', async () => {
      const formula = 'SUM(Places[Column1])+COUNTA(Places[Column2])'
      const plan = await planned([
        edit(5, 'Town'),
        edit(6, 'Column1'),
        edit(8, null, { cell: { formula } }),
      ])
      expect(plan.replaced.get('xl/worksheets/sheet2.xml')).toContain(
        'SUM(Places[Column1])+COUNTA(Places[Column1])',
      )
    })
  })

  it.each([
    [
      'Sales[@Amount]+sales[[#Totals],[Amount]]',
      'Sales[@[Net sales]]+sales[[#Totals],[Net sales]]',
    ],
    ['SUM(Sales[[Item]:[Amount]])', 'SUM(Sales[[Item]:[Net sales]])'],
    ["Other[Amount]&'Sales[Amount]'!A1&[1]!Sales[Amount]", undefined],
    ['Sales[#All]+Sales[@]+Sales', undefined],
    ['Sales[@Old]+SUM(Sales[[Item]:[Old]])+Sales[Item]', '#REF!+SUM(#REF!)+Sales[Item]'],
  ])('reads %s', (formula, renamed) => {
    const renames = new Map([
      [
        'sales',
        new Map([
          ['amount', 'Net sales'],
          ['old', null],
        ]),
      ],
    ])
    expect(renameColumnsInFormula(formula, renames)).toBe(renamed ?? formula)
  })

  it('writes the signs a structured reference escapes', () => {
    const renames = new Map([['sales', new Map([["cost [#1]'s", 'Rate @ #2']])]])
    expect(renameColumnsInFormula("Sales[Cost '['#1']''s]", renames)).toBe("Sales[[Rate '@ '#2]]")
  })
})
