// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

// the trial workbook in small (docs/spec/sheets-agent.md, Pivot cells, sheet references and op errors)
const EXPENSES = [
  ['Month', 'Category', 'Actual'],
  ['2027-01', 'Staff', 62300],
  ['2027-01', 'Goods', 17150],
  ['2027-02', 'Staff', 60800],
]

async function apply(path: string, ops: unknown[], extra: string[] = []) {
  const file = join(path, '..', `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json', ...extra])
}

async function part(path: string, name: string): Promise<string> {
  return (await JSZip.loadAsync(readFileSync(path))).file(name)!.async('string')
}

async function budget(): Promise<string> {
  const dir = tempDir()
  const table = join(dir, 'expenses.json')
  writeFileSync(table, JSON.stringify(EXPENSES))
  const out = join(dir, 'budget.xlsx')
  const created = await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
  expect(created.code, created.stdout + created.stderr).toBe(0)
  const setup = await apply(out, [
    { op: 'renameSheet', sheet: 'expenses', name: 'Expenses' },
    { op: 'addSheet', name: 'Summary' },
    { op: 'addSheet', name: 'Cost centres' },
  ])
  expect(setup.code, setup.stdout).toBe(0)
  return out
}

const PIVOT = {
  op: 'addPivot',
  sourceRange: 'Expenses!A1:C4',
  targetSheet: 'Summary',
  targetCell: 'A14',
  rowFields: 'Category',
  columnField: 'Month',
  values: [{ field: 'Actual', agg: 'sum', numFmt: '#,##0' }],
  name: 'ExpensesByMonth',
}

describe('sheet apply: the trial ops', () => {
  const table = { op: 'addTable', sheet: 'Expenses', range: 'A1:C4' }
  const move = { op: 'moveRange', sourceSheet: 'Expenses', sheet: 'Summary', target: 'A2' }

  it('A batch cannot move a table after inserting a row', async () => {
    const out = await budget()
    expect((await apply(out, [{ ...table, name: 'Costs' }])).code).toBe(0)
    const before = readFileSync(out)
    const r = await apply(out, [
      { op: 'insertRows', sheet: 'Expenses', row: 1, count: 1 },
      { ...move, source: 'A2:C5' },
    ])
    expect(r.json().message).toMatch(/Costs.*copyRange/)
    expect(readFileSync(out)).toEqual(before)
  })

  it('A batch cannot move the header of a table it just added', async () => {
    const out = await budget()
    const r = await apply(out, [table, { ...move, source: 'B1' }])
    expect(r.json().message).toMatch(/Table1.*copyRange/)
  })

  it('addPivot writes cells a refresh does not move', async () => {
    const out = await budget()
    const r = await apply(out, [PIVOT])
    expect(r.code, r.stdout).toBe(0)
    const read = await run([
      'sheet',
      'read',
      out,
      '--sheet',
      'Summary',
      '--range',
      'A14:D18',
      '--json',
    ])
    expect(read.json().detail.rows).toEqual([
      ['Sum of Actual', 'Month', null, null],
      ['Category', '2027-01', '2027-02', 'Grand Total'],
      ['Goods', 17150, null, 17150],
      ['Staff', 62300, 60800, 123100],
      ['Grand Total', 79450, 60800, 140250],
    ])
    expect(await part(out, 'xl/pivotTables/pivotTable1.xml')).toContain(
      '<location ref="A14:D18" firstHeaderRow="1" firstDataRow="2" firstDataCol="1"/>',
    )
  })

  it('addPivot aligns the heads of its numbers right', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const range = ['--sheet', 'Summary', '--range', 'A15:D16', '--formats', '--json']
    const read = (await run(['sheet', 'read', out, ...range])).json()
    const aligned = JSON.stringify(read.detail).match(/"horizontalAlign(?:ment)?":"right"/g)
    expect(aligned?.length, JSON.stringify(read.detail)).toBeGreaterThan(0)
  })

  it('deletePivot takes the PivotTable, its cache and its cells', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const wrong = await apply(out, [{ op: 'deletePivot', sheet: 'Summary', name: 'Other' }])
    expect(wrong.json().message).toContain('"ExpensesByMonth" at Summary!A14:D18')
    // the place is free for the next one in the same batch
    const r = await apply(out, [
      { op: 'insertRows', sheet: 'Summary', row: 1, count: 1 },
      { op: 'deletePivot', sheet: 'Summary', cell: 'B16' },
      { op: 'setCell', sheet: 'Summary', address: 'A15', value: 'gone' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const files = Object.keys((await JSZip.loadAsync(readFileSync(out))).files)
    expect(files.filter((name) => /pivot/i.test(name))).toEqual([])
    for (const name of ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml'])
      expect(await part(out, name)).not.toMatch(/pivot/i)
    const range = ['--sheet', 'Summary', '--range', 'A14:D20', '--json']
    const read = (await run(['sheet', 'read', out, ...range])).json()
    expect(read.detail.rows.flat().filter((v: unknown) => v !== null && v !== '')).toEqual(['gone'])
  })

  it('deletePivot leaves the cells beside the report filters', async () => {
    const out = await budget()
    const values = [PIVOT.values[0], { field: 'Actual', agg: 'count' }]
    const { columnField: _, ...plain } = PIVOT
    expect((await apply(out, [{ ...plain, values, pageFields: ['Month'] }])).code).toBe(0)
    const beside = [
      { op: 'setCell', sheet: 'Summary', address: 'C14', value: 7 },
      { op: 'setCell', sheet: 'Summary', address: 'B15', value: 8 },
    ]
    expect((await apply(out, beside)).code).toBe(0)
    const r = await apply(out, [{ op: 'deletePivot', sheet: 'Summary', name: PIVOT.name }])
    expect(r.code, r.stdout).toBe(0)
    const range = ['--sheet', 'Summary', '--range', 'A14:C19', '--json']
    const read = (await run(['sheet', 'read', out, ...range])).json()
    expect(read.detail.rows.flat().filter((v: unknown) => v !== null && v !== '')).toEqual([7, 8])
  })

  it('a deleted PivotTable is nothing to the rest of its save', async () => {
    const gone = { op: 'deletePivot', sheet: 'Summary', name: PIVOT.name }
    const link = { op: 'setHyperlink', target: 'https://a.example/', address: 'H1' }
    const { name: _, ...unnamed } = PIVOT
    const batches: [pivots: number, before: unknown[], after: unknown[]][] = [
      [0, [], [{ op: 'duplicateSheet', sheet: 'Cost centres', name: 'Copy' }]],
      [0, [{ ...link, sheet: 'Summary' }], [{ op: 'duplicateSheet', sheet: 'Cost centres' }]],
      [0, [], [{ ...link, sheet: 'Summary' }]],
      [0, [], [{ op: 'deleteSheet', sheet: 'Summary' }]],
      [0, [], [{ op: 'deleteSheet', sheet: 'Expenses' }]],
      [0, [], [{ op: 'deleteRows', sheet: 'Expenses', row: 1, count: 1 }]],
      [0, [], [{ op: 'deleteRows', sheet: 'Summary', row: 14, count: 5 }]],
      [0, [], [{ op: 'renameSheet', sheet: 'Summary', name: 'Result' }]],
      [1, [], [{ ...unnamed, targetCell: 'A30' }]],
      [1, [], [PIVOT]],
    ]
    for (const [pivots, before, after] of batches) {
      const out = await budget()
      const label = JSON.stringify(after)
      expect((await apply(out, [PIVOT])).code).toBe(0)
      if (before.length) expect((await apply(out, before)).code).toBe(0)
      const r = await apply(out, [gone, ...after])
      expect(r.code, label + r.stdout).toBe(0)
      const files = Object.keys((await JSZip.loadAsync(readFileSync(out))).files)
      const count = (kind: RegExp) => files.filter((name) => kind.test(name)).length
      expect(count(/pivotTables\/[^/]+\.xml$/), label).toBe(pivots)
      expect(count(/pivotCacheDefinition[^/]*\.xml$/), label).toBe(pivots)
      expect(count(/pivotCacheRecords[^/]*\.xml$/), label).toBeLessThanOrEqual(pivots)
      // one of the same name in a later save, too
      if (pivots || /Expenses"|"deleteSheet"|renameSheet/.test(label)) continue
      const again = await apply(out, [{ ...PIVOT, targetCell: 'A40' }])
      expect(again.code, label + again.stdout).toBe(0)
    }
  })

  it('clearing cells of a PivotTable is refused and names deletePivot', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    for (const op of [
      { op: 'clearRange', range: 'A1:D30' },
      { op: 'clearCell', address: 'B16' },
    ]) {
      const r = await apply(out, [{ ...op, sheet: 'Summary' }])
      expect(r.code).toBe(1)
      expect(r.json().message).toMatch(/"ExpensesByMonth" stands at A14:D18 .*deletePivot/)
    }
    expect((await apply(out, [{ op: 'clearRange', sheet: 'Summary', range: 'F1:G9' }])).code).toBe(
      0,
    )
  })

  it('clearing cells of a PivotTable added earlier in the batch is refused too', async () => {
    const out = await budget()
    const clear = { op: 'clearRange', sheet: 'Summary', range: 'A14:D17' }
    const r = await apply(out, [PIVOT, clear])
    expect(r.code).toBe(1)
    expect(r.json().message).toMatch(/"ExpensesByMonth" stands at A14:D18/)
    expect((await apply(out, [clear, PIVOT, { ...clear, range: 'F1:G9' }])).code).toBe(0)
  })

  it('addPivot puts its report filters above the body', async () => {
    const out = await budget()
    const { columnField: _, ...plain } = PIVOT
    const r = await apply(out, [{ ...plain, pageFields: [{ field: 'Month', item: '2027-01' }] }])
    expect(r.code, r.stdout).toBe(0)
    const range = ['--sheet', 'Summary', '--range', 'A14:B19']
    const read = await run(['sheet', 'read', out, ...range, '--formats', '--json'])
    expect(read.json().detail.rows).toEqual([
      ['Month', '2027-01'],
      [null, null],
      ['Category', 'Sum of Actual'],
      ['Goods', 17150],
      ['Staff', 62300],
      ['Grand Total', 79450],
    ])
    expect(read.json().detail.formats.B17).toMatchObject({ numberFormat: '#,##0' })
    expect(await part(out, 'xl/pivotTables/pivotTable1.xml')).toContain('<location ref="A16:B19"')
  })

  it('addPivot refuses to lie over the report filters of one before it in the batch', async () => {
    const out = await budget()
    const { columnField: _, ...plain } = PIVOT
    const filtered = { ...plain, pageFields: [{ field: 'Month' }] }
    const second = { ...plain, targetCell: 'B11', name: 'Second' }
    const r = await apply(out, [filtered, second])
    expect(r.code).not.toBe(0)
    expect(r.json().message).toContain('overlap pivot "ExpensesByMonth"')
    expect((await apply(out, [filtered, { ...second, targetCell: 'C11' }])).code).toBe(0)
  })

  it('sheet apply protects a report filter after inserting rows', async () => {
    const out = await budget()
    const pivot = { ...PIVOT, columnField: undefined, pageFields: [{ field: 'Month' }] }
    expect((await apply(out, [pivot])).code).toBe(0)
    const sheet = 'Summary'
    const r = await apply(out, [
      { op: 'insertRows', sheet, row: 14, count: 2 },
      { op: 'deleteRows', sheet, row: 16, count: 1 },
    ])
    expect(r.json().message).toContain('PivotTable "ExpensesByMonth" stands at A16:B21')
  })

  it('rows go into the source of a pivot, a subtotal does not', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const cache = 'xl/pivotCache/pivotCacheDefinition1.xml'
    const sheet = 'Expenses'
    const subtotal = { op: 'subtotal', sheet, range: 'A1:C4', groupBy: 'A', columns: ['C'] }
    const refused = await apply(out, [{ ...subtotal, function: 'sum' }])
    expect(refused.json().message).toContain('a pivot reads this sheet')
    for (const [row, count] of [
      [1, 1],
      [2, 3],
    ]) {
      const stays = await apply(out, [{ op: 'deleteRows', sheet, row, count }])
      expect(stays.json().message).toContain('header row, a row and a column of data must stay')
    }
    const inserted = await apply(out, [{ op: 'insertRows', sheet, row: 3, count: 2 }])
    expect(inserted.code, inserted.stdout).toBe(0)
    expect(await part(out, cache)).toContain('ref="A1:C6"')
    expect((await apply(out, [{ op: 'deleteRows', sheet, row: 3, count: 2 }])).code).toBe(0)
    expect(await part(out, cache)).toContain('ref="A1:C4"')
  })

  it('columns go in and out of the source of a pivot, but not one it uses', async () => {
    const out = await budget()
    const { columnField: _, ...plain } = PIVOT
    expect((await apply(out, [plain])).code).toBe(0)
    const sheet = 'Expenses'
    const added = { op: 'insertCols', sheet, column: 'B', count: 1 }
    const used = await apply(out, [added, { op: 'deleteCols', sheet, column: 'D', count: 1 }])
    expect(used.json().message).toContain('PivotTable "ExpensesByMonth" uses Actual')
    const free = await apply(out, [added, { op: 'deleteCols', sheet, column: 'A', count: 1 }])
    expect(free.code, free.stdout).toBe(0)
    expect(await part(out, 'xl/pivotCache/pivotCacheDefinition1.xml')).toContain('ref="A1:C4"')
    // Month is gone since: a later batch finds the fields by their headers
    const later = await apply(out, [{ op: 'deleteCols', sheet, column: 'C', count: 1 }])
    expect(later.json().message).toContain('uses Actual')
    const blank = await apply(out, [{ op: 'deleteCols', sheet, column: 'A', count: 1 }])
    expect(blank.code, blank.stdout).toBe(0)
  })

  it('inserting above a pivot on its source sheet moves both ranges', async () => {
    const out = await budget()
    const beside = { ...PIVOT, targetSheet: 'Expenses', targetCell: 'F1' }
    expect((await apply(out, [beside])).code).toBe(0)
    const r = await apply(out, [{ op: 'insertRows', sheet: 'Expenses', row: 1, count: 1 }])
    expect(r.code, r.stdout).toBe(0)
    expect(await part(out, 'xl/pivotTables/pivotTable1.xml')).toMatch(/<location\b[^>]*ref="F2:/)
    expect(await part(out, 'xl/pivotCache/pivotCacheDefinition1.xml')).toContain('ref="A2:C5"')
  })

  it('rows and columns go in and out beside a pivot on another sheet than its source, not inside', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const body = async () =>
      /<location\b[^>]*\bref="([^"]+)"/.exec(await part(out, 'xl/pivotTables/pivotTable1.xml'))![1]!
    const [first, last] = [...(await body()).matchAll(/\d+/g)].map(Number) as [number, number]
    const sheet = 'Summary'
    const above = { op: 'insertRows', sheet, row: 1, count: 2 }
    for (const op of [
      { op: 'insertRows', sheet, row: first + 3, count: 1 },
      { op: 'deleteRows', sheet, row: last + 2, count: 1 },
      { op: 'deleteRows', sheet, row: first + 2, count: last - first + 1 },
      { op: 'insertCols', sheet, column: 'B', count: 1 },
    ]) {
      const refused = await apply(out, [above, op])
      expect(refused.json().message).toContain('PivotTable "ExpensesByMonth" stands at A')
    }
    const beside = await apply(out, [above, { op: 'insertRows', sheet, row: last + 3, count: 1 }])
    expect(beside.code, beside.stdout).toBe(0)
    expect(await body()).toMatch(new RegExp(`^A${first + 2}:[A-Z]+${last + 2}$`))
  })

  it('a subtotal cannot insert rows inside a PivotTable on another sheet', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const before = readFileSync(out)
    const refused = await apply(out, [
      {
        op: 'subtotal',
        sheet: 'Summary',
        range: 'A15:D17',
        groupBy: 'A',
        columns: ['B'],
        function: 'sum',
      },
    ])
    expect(refused.code, refused.stdout).not.toBe(0)
    expect(refused.json().message).toContain('no row or column goes in or out of it')
    expect(readFileSync(out)).toEqual(before)
  })

  it('addPivot applies numFmt to every value cell', async () => {
    const out = await budget()
    expect((await apply(out, [PIVOT])).code).toBe(0)
    const read = await run(['sheet', 'read', out, '--sheet', 'Summary', '--formats', '--json'])
    const formats = read.json().detail.formats
    for (const cell of ['B16', 'D16', 'B17', 'C17', 'D18'])
      expect(formats[cell], cell).toMatchObject({ numberFormat: '#,##0' })
    expect(formats.B15?.numberFormat).toBeUndefined()
  })

  it('addPivot has dates, codes and logical values as Excel does', async () => {
    const out = await budget()
    const sheet = 'Cost centres'
    const setup = await apply(out, [
      {
        op: 'setRange',
        sheet,
        range: 'A1:C4',
        values: [
          ['Day', 'Done', 'Hours'],
          [46023, true, 1],
          [46024, false, 2],
          [46023, true, 4],
        ],
      },
      { op: 'formatRange', sheet, range: 'A2:A4', format: { numberFormat: 'yyyy-mm-dd' } },
      {
        op: 'addPivot',
        sourceRange: `'${sheet}'!A1:C4`,
        targetSheet: 'Summary',
        targetCell: 'A1',
        rowFields: ['Day', 'Done'],
        values: [{ field: 'Hours', agg: 'sum' }],
      },
    ])
    expect(setup.code, setup.stdout).toBe(0)
    const cache = await part(out, 'xl/pivotCache/pivotCacheDefinition1.xml')
    expect(cache).toContain('<d v="2026-01-01T00:00:00"/><d v="2026-01-02T00:00:00"/>')
    expect(cache).toContain('<b v="0"/><b v="1"/>')
    const records = await part(out, 'xl/pivotCache/pivotCacheRecords1.xml')
    expect(
      [...records.matchAll(/<r><x v="(\d)"\/><x v="(\d)"/g)].map((m) => m[1]! + m[2]!),
    ).toEqual(['01', '10', '01'])
    const read = await run(['sheet', 'read', out, '--sheet', 'Summary', '--formats', '--json'])
    expect(read.json().detail.formats.A2).toMatchObject({ numberFormat: 'yyyy-mm-dd' })
  })

  it('addPivot refuses a Show values as mode the file could not hold, in words', async () => {
    const out = await budget()
    const values = [
      { field: 'Actual', agg: 'sum', showDataAs: 'rankDescending', baseField: 'Category' },
    ]
    const r = await apply(out, [{ ...PIVOT, values }])
    expect(r.code).toBe(1)
    expect(r.stdout + r.stderr).toContain(
      'A pivot that shows its values as rankDescending cannot be saved yet. Use one of: percentOfTotal,',
    )
  })

  it("addPivot's data field names a number format styles.xml has", async () => {
    const out = await budget()
    const accounting = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)'
    const values = [
      { field: 'Actual', agg: 'sum', numFmt: accounting },
      { field: 'Actual', agg: 'max', numFmt: '#,##0.0 "kr"' },
      { field: 'Actual', agg: 'min', numFmt: '0.00' },
    ]
    const r = await apply(out, [{ ...PIVOT, columnField: undefined, values }])
    expect(r.code, r.stdout).toBe(0)
    const table = await part(out, 'xl/pivotTables/pivotTable1.xml')
    const ids = [...table.matchAll(/<dataField\b[^>]*?(?:numFmtId="(\d+)")?\/>/g)].map((m) => m[1])
    expect(ids).toHaveLength(3)
    expect(ids[2]).toBe('2')
    const styles = await part(out, 'xl/styles.xml')
    const code = (id: string | undefined) =>
      new RegExp(`<numFmt numFmtId="${id}" formatCode="([^"]*)"`).exec(styles)?.[1]
    expect(code(ids[0])).toBe(accounting.replaceAll('"', '&quot;'))
    expect(code(ids[1])).toBe('#,##0.0 &quot;kr&quot;')
  })

  it('addPivot and listRef take a sheet-qualified range', async () => {
    const out = await budget()
    const r = await apply(out, [
      { ...PIVOT, sourceRange: "'Expenses'!A1:C4", targetSheet: 'Cost centres', targetCell: 'A1' },
      {
        op: 'setDataValidation',
        sheet: 'Summary',
        range: 'B2:B9',
        validation: { kind: 'listRef', range: "'Cost centres'!A3:A4" },
      },
      {
        op: 'setDataValidation',
        sheet: 'Cost centres',
        range: 'H2:H9',
        validation: { kind: 'listRef', range: 'Expenses!B2:B4' },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const xml = await part(out, 'xl/pivotCache/pivotCacheDefinition1.xml')
    expect(xml).toContain('sheet="Expenses"')
    expect(xml).toContain('ref="A1:C4"')
    expect(await part(out, 'xl/worksheets/sheet2.xml')).toContain(
      "<xm:f>'Cost centres'!$A$3:$A$4</xm:f>",
    )
    expect(await part(out, 'xl/worksheets/sheet3.xml')).toContain('<xm:f>Expenses!$B$2:$B$4</xm:f>')

    const clash = await apply(out, [{ ...PIVOT, sheet: 'Summary', targetCell: 'H20' }])
    expect(clash.code).toBe(1)
    expect(clash.json().message).toContain('Expenses')
    expect(clash.json().message).toContain('Summary')
  })

  it('a malformed range is refused in words', async () => {
    const out = await budget()
    for (const sourceRange of ['A1:C', 'Expenses!A1:', 'Nope!A1:C4']) {
      const r = await apply(out, [{ ...PIVOT, sourceRange }])
      expect(r.code, sourceRange).toBe(1)
      expect(r.json().message).not.toMatch(/\/\^|pattern/)
    }
    const bad = await apply(out, [{ ...PIVOT, sourceRange: 'A1:C' }])
    expect(bad.json().message).toContain('A1:E10 or Sheet!A1:E10')
  })

  it('addPivot rides with column widths and names the op that moves rows', async () => {
    const out = await budget()
    const layout = await apply(
      out,
      [
        { op: 'setColWidth', sheet: 'Summary', column: 'A', widthPx: 170 },
        { op: 'setFreeze', sheet: 'Expenses', rows: 1, columns: 1 },
        { op: 'setRowHeight', sheet: 'Expenses', row: 1, heightPoints: 20 },
        PIVOT,
      ],
      ['--dry-run'],
    )
    expect(layout.code, layout.stdout).toBe(0)
    const moved = await apply(out, [
      { op: 'setColWidth', sheet: 'Summary', column: 'A', widthPx: 170 },
      { op: 'insertRows', sheet: 'Summary', row: 3, count: 1 },
      PIVOT,
    ])
    expect(moved.code).toBe(1)
    expect(moved.json().message).toContain('ops[1] (insertRows)')
    expect(moved.json().message).toContain('ops[2]')
  })

  it('sheet not found and unknown ops suggest the closest name', async () => {
    const out = await budget()
    const r = await apply(
      out,
      [
        { op: 'setCell', sheet: 'Expense', address: 'A1', value: 'x' },
        { op: 'setHeading', sheet: 'Summary', range: 'A1' },
        { op: 'setNumberFormat', sheet: 'Summary', range: 'A1', format: '0.00' },
        { op: 'removeSheet', sheet: 'Summary' },
      ],
      ['--mode', 'best-effort'],
    )
    const failures = r.json().detail.failures
    expect(failures[0]).toMatchObject({
      index: 0,
      code: 'sheet_not_found',
      did_you_mean: 'Expenses',
    })
    expect(failures[0].message).toContain('did you mean "Expenses"')
    expect(failures[1]).toMatchObject({
      index: 1,
      code: 'unknown_op',
      did_you_mean: 'applyCellStyle',
    })
    expect(failures[2]).toMatchObject({ index: 2, code: 'unknown_op', did_you_mean: 'formatRange' })
    expect(failures[3]).toMatchObject({ index: 3, code: 'unknown_op', did_you_mean: 'deleteSheet' })
  })

  it('a failure names the op the caller sent', async () => {
    const out = await budget()
    const r = await apply(
      out,
      [
        { op: 'setCell', sheet: 'Summary', address: 'A1', value: 'a' },
        { op: 'setCell', sheet: 'Summary', address: 'A2', value: 'b' },
        { op: 'setCell', sheet: 'Summary', address: 'A3', value: 'c' },
        { op: 'insertRows', sheet: 'Summary', row: 3 },
      ],
      ['--mode', 'best-effort', '--dry-run'],
    )
    const [failure] = r.json().detail.failures
    expect(failure).toMatchObject({ index: 3, op: 'insertRows' })
    expect(failure.message).toContain('count')
    expect(failure.message).not.toMatch(/operations[.[]0/)
  })

  it('sheet read lists conditional format rules', async () => {
    const out = await budget()
    const r = await apply(out, [
      {
        op: 'addConditionalFormat',
        sheet: 'Expenses',
        range: 'C2:C4',
        rule: {
          kind: 'number',
          operator: 'lessThan',
          value: 0,
          format: { fillColor: '#FFC7CE', fontColor: '#9C0006' },
        },
      },
      {
        op: 'addConditionalFormat',
        sheet: 'Expenses',
        range: 'C2:C4',
        rule: { kind: 'dataBar', color: '#5B9BD5' },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const read = await run(['sheet', 'read', out, '--sheet', 'Expenses', '--json'])
    // the newest first, as in Excel
    expect(read.json().detail.features.conditionalFormats).toEqual([
      expect.objectContaining({ range: 'C2:C4', type: 'dataBar', colors: ['#5B9BD5'] }),
      expect.objectContaining({
        range: 'C2:C4',
        type: 'cellIs',
        operator: 'lessThan',
        formulas: ['0'],
        style: expect.objectContaining({ fillColor: '#FFC7CE', fontColor: '#9C0006' }),
      }),
    ])
  })

  it('the break-even INDEX/MATCH formula reads the first month', async () => {
    const dir = tempDir()
    const model = join(dir, 'model.json')
    writeFileSync(
      model,
      JSON.stringify({
        sheets: [
          {
            name: 'Forecast',
            rows: [
              ['Month', 'Profit'],
              ['Jan 2027', -5],
              ['Feb 2027', 0],
              ['Mar 2027', 7],
            ],
          },
          {
            name: 'Summary',
            rows: [
              [
                'Break-even month',
                '=IFERROR(INDEX(Forecast!A2:A4,MATCH(TRUE,INDEX(Forecast!B2:B4>0,0),0)),"not reached")',
              ],
            ],
          },
        ],
      }),
    )
    const out = join(dir, 'model.xlsx')
    const created = await run(['create', '--type', 'xlsx', '--from', model, '--out', out])
    expect(created.code, created.stdout + created.stderr).toBe(0)
    const read = await run(['sheet', 'read', out, '--sheet', 'Summary', '--range', 'B1', '--json'])
    expect(read.json().detail.rows).toEqual([['Mar 2027']])
  })

  it('addChart takes a sheet-qualified range', async () => {
    const out = await budget()
    const chart = { op: 'addChart', chartType: 'column', anchorCell: 'E2' }
    const r = await apply(out, [{ ...chart, dataRange: 'Expenses!B1:C4' }])
    expect(r.code, r.stdout).toBe(0)
    const read = await run(['sheet', 'read', out, '--sheet', 'Expenses', '--json'])
    expect(read.json().detail.features.charts).toHaveLength(1)
    const clash = await apply(out, [{ ...chart, sheet: 'Summary', dataRange: 'Expenses!B1:C4' }])
    expect(clash.code).toBe(1)
    expect(clash.json().message).toContain("the op's sheet is Summary")
    const apart = await apply(out, [{ ...chart, dataRange: 'B1:B4,C1:C4' }])
    expect(apart.code).toBe(1)
    expect(apart.json().message).toContain('seriesData')
  })

  it('an enum value gets did_you_mean', async () => {
    const out = await budget()
    const rule = { kind: 'number', operator: 'less', value: 0, format: { fillColor: '#FF0000' } }
    const r = await apply(
      out,
      [{ op: 'addConditionalFormat', sheet: 'Expenses', range: 'C2:C4', rule }],
      ['--mode', 'best-effort', '--dry-run'],
    )
    const [failure] = r.json().detail.failures
    expect(failure).toMatchObject({ index: 0, did_you_mean: 'lessThan' })
  })
})
