// SPDX-License-Identifier: Apache-2.0
// What a call of ours in upstream's files gives a person, where no other test turns red when an
// update of the engine takes that call away (UPSTREAM.md).
import { afterEach, describe, expect, it } from 'vitest'
import { chartDataFromColumns, chartDataFromValues } from '../../src/domain/chart-visual'
import { applyChartEdit } from '../../src/gateway/xlsx-chart'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
  type EntrySource,
  type SheetPivotAddition,
} from '../../src/gateway/xlsx-gateway'
import { applyStructuralOps } from '../../src/gateway/xlsx-structure'
import { setChartPartPatch } from '../../src/glad/chart-patch'
import { changed, clear, MARKED, partsOf, withText } from '../deleted-content-kit'

type Plan = Parameters<typeof planCellEditsToXlsx>
type Wish = { [Place in keyof Plan & `${number}`]?: Plan[Place] }
/** a save with these arguments of the plan, by their place */
async function save(book: Buffer, wish: Wish, source?: EntrySource) {
  const args = Object.assign([source ?? (await createBufferEntrySource(book)), []], wish)
  // Array.from fills the places left out, which then take their defaults
  const plan = await planCellEditsToXlsx(...(Array.from(args) as unknown as Plan))
  return partsOf((await assembleWithJsZip(book, plan)).buffer)
}

const pivot: SheetPivotAddition = {
  sheetName: 'Main',
  sourceSheetName: 'Side',
  sourceArea: { startRow: 0, startColumn: 0, endRow: 2, endColumn: 1 },
  location: { startRow: 30, startColumn: 0, endRow: 33, endColumn: 1 },
  name: 'New',
  fieldNames: ['TKtablehdrKT', 'Amount'],
  rowFieldIndices: [0],
  rowItems: ['TKtablecellKT', 'keep'],
  values: [{ fieldIndex: 1, agg: 'sum' }],
}

describe('a chart', () => {
  it('of one column of numbers, or of named columns, has a gap for an empty cell', () => {
    const only = chartDataFromValues([
      ['Size', 'Note'],
      ['none', 'a'],
      [4, 'b'],
      [null, 'c'],
    ])!
    expect(only.series).toEqual([{ name: 'Size', values: [0, 4, 0], blanks: [2], column: 0 }])
    const rows = [
      ['Month', 'x', 'Sales'],
      ['Jan', null, 4],
      ['Feb', null, null],
    ]
    const named = chartDataFromColumns(rows, ['A', 'C'], { startColumn: 0, endColumn: 2 })
    expect(named.series[0]).toMatchObject({ values: [4, 0], blanks: [1] })
  })

  describe('with an axis unit, a second axis or a trendline', () => {
    afterEach(() => setChartPartPatch(null))
    const edit = { chartPath: 'xl/charts/chart1.xml', trendlines: { 0: 'linear' as const } }

    it('is written by our chart writers, and never saved without them', () => {
      expect(() => applyChartEdit('<c:chartSpace/>', edit)).toThrow('GladOffice chart writers')
      setChartPartPatch((xml, { trendlines }) => `${xml}<!--${trendlines?.[0]}-->`)
      expect(applyChartEdit('<c:chartSpace/>', edit)).toBe('<c:chartSpace/><!--linear-->')
    })
  })
})

describe('a new PivotTable', () => {
  it('is saved together with a column made wider on its sheet, but not with moved rows', async () => {
    const width = { kind: 'set-col-size', start: 0, end: 0, size: 30 } as const
    const parts = await save(MARKED, { 2: [{ sheetName: 'Main', ops: [width] }], 15: [pivot] })
    expect(parts.get('xl/worksheets/sheet1.xml')).toContain('customWidth="1"')
    expect([...parts.keys()].join()).toContain('xl/pivotTables/')
    const rows = { kind: 'insert-rows', index: 0, count: 1 } as const
    await expect(
      save(MARKED, { 2: [{ sheetName: 'Main', ops: [rows] }], 15: [pivot] }),
    ).rejects.toThrow('save the pivot first')
  })

  it('reads the right texts beside an empty shared string and a reading above letters', async () => {
    const book = await changed(MARKED, (parts) => {
      const strings = parts.get('xl/sharedStrings.xml')!
      const reading = '<rPh sb="0" eb="1"><t>above</t></rPh>'
      parts.set(
        'xl/sharedStrings.xml',
        strings.replace('<si><t>Name</t></si>', '<si/>').replace('keep</t>', `$&${reading}`),
      )
    })
    const parts = await save(book, { 15: [pivot] })
    const cache = [...parts].find(([name]) => /pivotCacheDefinition\d+\.xml$/.test(name))![1]
    const records = [...parts].find(([name]) => /pivotCacheRecords\d+\.xml$/.test(name))![1]
    expect(cache).toContain('<s v="TKtablecellKT"/><s v="keep"/>')
    expect(records).toMatch(/<r><x v="0"\/><n v="1"\/><\/r><r><x v="1"\/><n v="2"\/><\/r>/)
  })
})

describe('a sheet whose name has an apostrophe, read by a sheet too large to rewrite', () => {
  const LARGE = 'xl/worksheets/sheet1.xml'
  const setUp = async () => {
    const book = await changed(MARKED, (parts) => {
      const workbook = parts.get('xl/workbook.xml')!
      parts.set('xl/workbook.xml', workbook.replace('name="Side"', `name="Bob's data"`))
      parts.set(LARGE, parts.get(LARGE)!.replace('[1]Data!$A$1', `'Bob''s data'!A2`))
    })
    const source = await createBufferEntrySource(book)
    const large: EntrySource = {
      paths: () => source.paths(),
      has: (path) => source.has(path),
      readText: (path) => source.readText(path),
      canPatch: async (path) => path !== LARGE,
      containsText: async (path, needle) => (await source.readText(path)).includes(needle),
    }
    return { book, large }
  }

  it('keeps its rows, as the formulas could not follow them', async () => {
    const { book, large } = await setUp()
    const ops = [{ kind: 'insert-rows', index: 0, count: 1 } as const]
    await expect(save(book, { 2: [{ sheetName: "Bob's data", ops }] }, large)).rejects.toThrow(
      'too large to rewrite',
    )
  })

  it('is not deleted, as the formulas could not lose it', async () => {
    const { book, large } = await setUp()
    const order = ['Main', 'TKsheetnameKT']
    const sheets = { renames: [], additions: [], removals: ["Bob's data"], order }
    await expect(save(book, { 4: sheets }, large)).rejects.toThrow('deleting it is not allowed')
  })
})

it('a sheet is not deleted while a PivotTable elsewhere reads a table on it by name', async () => {
  const withPivot = await save(MARKED, { 15: [pivot] })
  const book = await changed(MARKED, (parts) => {
    for (const [name, text] of withPivot)
      parts.set(
        name,
        text.replace(/<worksheetSource [^>]*>/, '<worksheetSource name="tktablenamekt"/>'),
      )
  })
  const order = ['Main', 'TKsheetnameKT']
  const sheets = { renames: [], additions: [], removals: ['Side'], order }
  await expect(save(book, { 4: sheets })).rejects.toThrow('reads its source data from table')
})

it('a new sheet never gets the name of another in other capitals, which Excel cannot open', async () => {
  const order = ['Main', 'Side', 'TKsheetnameKT', 'MAIN']
  const sheets = { renames: [], additions: [{ name: 'MAIN' }], removals: [], order }
  await expect(save(MARKED, { 4: sheets })).rejects.toThrow('the same name')
})

describe('in a file whose part names differ from its links in capitals', () => {
  /** both sheets with a chart show this one, or only the last sheet does */
  it.each([
    ['chart1', 'keeps its data', 'numbers'],
    ['chart2', 'goes with its data', undefined],
  ])('%s of a deleted sheet %s', async (chart, _, left) => {
    const data = 'xl/embeddings/data.xlsx'
    const book = await changed(MARKED, (parts) => {
      const second = 'xl/drawings/_rels/drawing2.xml.rels'
      parts.set(second, parts.get(second)!.replace('chart2', chart))
      const [root] = /<Relationships [^>]*>/.exec(parts.get(second)!)!
      const type = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package'
      const link = `<Relationship Id="rId1" Type="${type}" Target="../embeddings/data.xlsx"/>`
      const rels = `xl/charts/_rels/${chart.replace('c', 'C')}.xml.rels`
      parts.set(rels, `${root}${link}</Relationships>`)
      parts.set(data, 'numbers')
    })
    const removals = ['TKsheetnameKT']
    const sheets = { renames: [], additions: [], removals, order: ['Main', 'Side'] }
    const parts = await save(book, { 4: sheets })
    expect(parts.has('xl/worksheets/sheet3.xml')).toBe(false)
    expect(parts.get(data)).toBe(left)
  })

  const edit = { drawingPath: 'xl/drawings/drawing1.xml', drawingIndex: 0, remove: true as const }

  it('a deleted picture is gone from the file, and from its list of content types', async () => {
    const types = '[Content_Types].xml'
    const book = await changed(MARKED, (parts) => {
      parts.set('xl/media/Image1.png', parts.get('xl/media/image1.png')!)
      parts.delete('xl/media/image1.png')
      const own = '<Override PartName="/xl/media/IMAGE1.png" ContentType="image/png"/></Types>'
      parts.set(types, parts.get(types)!.replace('</Types>', own))
    })
    const parts = await save(book, { 18: [edit] })
    expect([...parts.keys()].join()).not.toMatch(/media\/image1\.png/i)
    expect(parts.get(types)).not.toMatch(/media\/image1\.png/i)
  })

  it('a deleted picture stays in the file while another sheet shows it', async () => {
    const rels = 'xl/drawings/_rels/drawing2.xml.rels'
    const book = await withText(MARKED, rels, 'media/image3.png', 'media/Image1.png')
    const parts = await save(book, { 18: [edit] })
    expect(parts.has('xl/media/image1.png')).toBe(true)
  })
})

it('a note keeps the box a person gave it when another note is edited', async () => {
  const drawing = 'xl/drawings/vmlDrawing1.vml'
  const own = '3, 31, 6, 1</x:Anchor>'
  const book = await changed(MARKED, (parts) => {
    // C4, the box after the one of C3
    parts.set(
      drawing,
      parts
        .get(drawing)!
        .replace(/\d+, \d+, \d+, \d+<\/x:Anchor>(?=(?:(?!x:Anchor)[^])*<x:Row>3<)/, own),
    )
  })
  const notes = [
    { row: 2, column: 2, author: 'A', text: 'edited' },
    { row: 3, column: 2, author: 'Keep Author', text: 'note kept' },
  ]
  const parts = await save(book, { 13: [{ sheetName: 'Main', notes }] })
  expect(parts.get('xl/comments1.xml')).toContain('edited')
  const box = parts
    .get(drawing)!
    .split('<v:shape ')
    .find((shape) => shape.includes('<x:Row>3<'))
  expect(box).toContain(own)
})

it('a conditional format the grid cannot show stays when a cell is edited', async () => {
  const rule =
    '<cfRule type="timePeriod" priority="1" timePeriod="today"><formula>1</formula></cfRule>'
  const block = `<conditionalFormatting sqref="A1:A5">${rule}</conditionalFormatting>`
  const sheet = 'xl/worksheets/sheet1.xml'
  const book = await withText(MARKED, sheet, '<dataValidations ', `${block}<dataValidations `)
  const parts = await save(book, {
    1: [clear(1)],
    7: [{ sheetName: 'Main', rules: [], shown: [] }],
  })
  expect(parts.get(sheet)).toContain(block)
})

describe('a new table, in a file with names and links in single quotes', () => {
  const table = (name: string, startRow: number) => ({
    sheetName: 'Side',
    area: { startRow, endRow: startRow + 2, startColumn: 0, endColumn: 0 },
    name,
    columnNames: ['One'],
    bandedRows: true,
  })
  // a part with a comment is read in the spelling it has
  const quoted = (part: string) =>
    changed(MARKED, (parts) => {
      const [declaration, root] = parts.get(part)!.split('?>')
      parts.set(part, `${declaration}?><!-- a vendor -->${root!.replaceAll('"', "'")}`)
    })

  it('takes no name the workbook has given already', async () => {
    const book = await quoted('xl/workbook.xml')
    await expect(save(book, { 14: [table('tkdefnamekt', 20)] })).rejects.toThrow('collides with')
  })

  it('does not lie over another table, and that one moves with its rows', async () => {
    const book = await quoted('xl/worksheets/_rels/sheet2.xml.rels')
    await expect(save(book, { 14: [table('New', 1)] })).rejects.toThrow('overlaps an existing')
    const rows = { kind: 'insert-rows', index: 0, count: 1 } as const
    const parts = await save(book, { 2: [{ sheetName: 'Side', ops: [rows] }] })
    expect(parts.get('xl/tables/table1.xml')).toContain('ref="A2:B4"')
  })
})

it('a table that grew in the grid is saved with its new row and column', async () => {
  const growth = { sheetName: 'Side', name: 'TKtablenameKT', appendRows: 1, appendColumns: ['Tax'] }
  const table = (await save(MARKED, { 32: [growth] })).get('xl/tables/table1.xml')
  expect(table).toContain('ref="A1:C4"')
  expect(table).toContain('name="Tax"')
})

it('dragged cells that reach the writer of whole rows are refused, never left behind', () => {
  const range = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }
  const op = { kind: 'insert-cells', range, shift: 'down' }
  expect(() =>
    applyStructuralOps('<worksheet><sheetData/></worksheet>', [op as never], 'Main'),
  ).toThrow('Cells move by moveCells')
})
