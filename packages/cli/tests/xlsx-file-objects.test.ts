// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, A file's own tables, shapes and visuals: sheet apply edits the
// tables, shapes and visuals a workbook already holds, addressed by what sheet read lists.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { XlsxEngine } from '@gladoffice/xlsx-wasm/engine'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { run, tempDir } from './helpers'

const DATA = [
  ['region', 'q1', 'q2'],
  ['North', 120, 150],
  ['South', 80, 95],
  ['West', 200, 210],
]

async function book(): Promise<string> {
  const dir = tempDir()
  const table = join(dir, 'sales.json')
  writeFileSync(table, JSON.stringify(DATA))
  const out = join(dir, 'sales.xlsx')
  const made = await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
  expect(made.code, made.stdout + made.stderr).toBe(0)
  return out
}

async function apply(path: string, ops: unknown[]) {
  const file = join(path, '..', `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(file, JSON.stringify(ops))
  return run(['sheet', 'apply', path, '--ops', file, '--json'])
}

const part = (path: string, name: string) => {
  const entry = unzipSync(readFileSync(path))[name]
  return entry ? strFromU8(entry) : undefined
}
const cell = (sheet: string, address: string) =>
  new RegExp(`<c r="${address}"[^>]*>[\\s\\S]*?</c>`).exec(sheet)?.[0] ?? ''

async function features(path: string) {
  const r = await run(['sheet', 'read', path, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail.features
}

describe('a file’s own tables, shapes and visuals', () => {
  it("sheet apply edits a file's own table rows and columns", async () => {
    const out = await book()
    expect((await apply(out, [{ op: 'addTable', range: 'A1:C4', name: 'Sales' }])).code).toBe(0)
    expect((await features(out)).tables).toEqual([{ name: 'Sales', range: 'A1:C4', filter: 'on' }])

    // inside: a row before data row 2 and a column before table column 2
    const inside = await apply(out, [
      { op: 'addTableRow', tableName: 'Sales', row: 2 },
      { op: 'addTableColumn', tableName: 'sales', column: 2, columnName: 'Code' },
    ])
    expect(inside.code, inside.stdout).toBe(0)
    let table = part(out, 'xl/tables/table1.xml')!
    expect(table).toContain('ref="A1:D5"')
    expect(table).toMatch(/<tableColumn id="\d+" name="Code"\/>/)
    let sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'B1')).toBeTruthy()
    expect(cell(sheet, 'C4')).toContain('80') // South q1 moved down a row and right a column

    // after the end: two rows and a column, which the save's table edit takes in
    const appended = await apply(out, [
      { op: 'addTableRow', tableName: 'Sales', count: 2 },
      { op: 'addTableColumn', tableName: 'Sales', columnName: 'Q3' },
      { op: 'setCell', address: 'A6', value: 'East' },
    ])
    expect(appended.code, appended.stdout).toBe(0)
    table = part(out, 'xl/tables/table1.xml')!
    expect(table).toContain('ref="A1:E7"')
    expect(table).toContain('<autoFilter ref="A1:E7"/>')
    expect(table).toMatch(/name="Q3"\/><\/tableColumns>/)
    expect(table).toContain('<tableColumns count="5">')

    // deleting rows and columns shrinks it; a table keeps one data row
    const shrunk = await apply(out, [
      { op: 'deleteTableRow', tableName: 'Sales', row: 5, count: 2 },
      { op: 'deleteTableColumn', tableName: 'Sales', column: 2 },
    ])
    expect(shrunk.code, shrunk.stdout).toBe(0)
    table = part(out, 'xl/tables/table1.xml')!
    expect(table).toContain('ref="A1:D5"')
    expect(table).not.toContain('name="Code"')
    sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'B4')).toContain('80')

    const tooMany = await apply(out, [
      { op: 'deleteTableRow', tableName: 'Sales', row: 1, count: 4 },
    ])
    expect(tooMany.code).toBe(1)
    expect(tooMany.json().message).toContain('at least one data row')
    const clash = await apply(out, [{ op: 'addTableColumn', tableName: 'Sales', columnName: 'q1' }])
    expect(clash.code).toBe(1)
    expect(clash.json().message).toContain('already has a column')
    const missing = await apply(out, [{ op: 'addTableRow', tableName: 'Nope' }])
    expect(missing.code).toBe(1)
    expect(missing.json().message).toContain('no table "Nope"')
    // a row change of the sheet after an append is a second batch
    const after = await apply(out, [
      { op: 'addTableRow', tableName: 'Sales' },
      { op: 'insertRows', row: 1, count: 1 },
    ])
    expect(after.code).toBe(1)
    expect(after.json().message).toContain('second sheet apply')
  })

  /** A1:D4 as Excel writes it: a filter over the data, a calculated Amount and a totals row */
  async function withTotals(): Promise<string> {
    const amount = 'T[[#This Row],[Qty]]*T[[#This Row],[Price]]'
    const out = await book()
    const made = await apply(out, [
      {
        op: 'setRange',
        start: 'A1',
        values: [
          ['Item', 'Qty', 'Price', 'Amount'],
          ['a', 1, 10, null],
          ['b', 2, 20, null],
          ['Total', null, null, null],
        ],
      },
      { op: 'addTable', range: 'A1:D4', name: 'T' },
    ])
    expect(made.code, made.stdout).toBe(0)
    const files = unzipSync(readFileSync(out))
    const path = 'xl/tables/table1.xml'
    files[path] = strToU8(
      strFromU8(files[path]!)
        .replace(/ totalsRowShown="\d"/, '')
        .replace('<table ', '<table totalsRowCount="1" ')
        .replace(/<autoFilter ref="A1:D4"/, '<autoFilter ref="A1:D3"')
        .replace(
          /(<tableColumn [^>]*name="Amount")[^>]*\/>/,
          `$1 totalsRowFunction="sum"><calculatedColumnFormula>${amount}</calculatedColumnFormula></tableColumn>`,
        ),
    )
    writeFileSync(out, zipSync(files))
    const filled = await apply(out, [
      { op: 'setCell', address: 'D2', value: `=${amount}` },
      { op: 'setCell', address: 'D3', value: `=${amount}` },
      { op: 'setCell', address: 'D4', value: '=SUBTOTAL(109,T[Amount])' },
      { op: 'setCell', address: 'F1', value: '=SUM(T[Price])' },
      { op: 'setCell', address: 'F2', value: '=SUM(T[Amount])' },
    ])
    expect(filled.code, filled.stdout).toBe(0)
    return out
  }

  async function implicitTotal() {
    const out = await book()
    const made = await apply(out, [
      { op: 'addTable', range: 'A1:C4', name: 'Sales' },
      { op: 'setRange', start: 'E1', values: [['q1'], [3]] },
      { op: 'addTable', range: 'E1:E2', name: 'Other' },
    ])
    expect(made.code, made.stdout).toBe(0)
    const files = unzipSync(readFileSync(out))
    const path = 'xl/worksheets/sheet1.xml'
    const xml = strFromU8(files[path]!)
    files[path] = strToU8(xml.replace(cell(xml, 'C2'), '<c r="C2"><f>SUM([q1])</f></c>'))
    writeFileSync(out, zipSync(files))
    return out
  }

  it('moveRange takes the table with its cells before the next copy', async () => {
    const out = await implicitTotal()
    const result = await apply(out, [
      { op: 'moveRange', source: 'A1:C4', target: 'G1' },
      { op: 'copyRange', source: 'I2', target: 'K2' },
    ])
    expect(result.code, result.stdout).toBe(0)
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'I2')).toContain('<f>SUM([q1])</f>')
    expect(cell(sheet, 'K2')).toContain('<f>SUM(Sales[q1])</f>')
    expect(part(out, 'xl/tables/table1.xml')).toContain('ref="G1:I4"')
  })

  it('sheet apply names the source table on copy, fill and move outside it', async () => {
    const out = await implicitTotal()
    const result = await apply(out, [
      { op: 'copyRange', source: 'C2', target: 'E2' },
      { op: 'fillRange', source: 'C2', target: 'C4:C5' },
      { op: 'moveRange', source: 'C2', target: 'G2' },
    ])
    expect(result.code, result.stdout).toBe(0)
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'C4')).toContain('<f>SUM([q1])</f>')
    for (const address of ['E2', 'C5', 'G2'])
      expect.soft(cell(sheet, address)).toContain('<f>SUM(Sales[q1])</f>')
  })

  it('sheet apply refuses to remove a table read implicitly by its cells', async () => {
    const out = await implicitTotal()
    const result = await apply(out, [{ op: 'deleteTable', tableName: 'Sales' }])
    expect(result.code).toBe(1)
    expect(result.json().message).toContain('reads table "Sales"')
  })

  it.each([
    ['_x000a_', '\r\n'],
    ['&#10;', '\n'],
    ['&#10;', "'\n"],
    ['\n', '\n'],
  ])('sheet apply keeps a multiline total for header %j and reference %j', async (header, ref) => {
    const out = await withTotals()
    const files = unzipSync(readFileSync(out))
    const path = 'xl/worksheets/sheet1.xml'
    const table = 'xl/tables/table1.xml'
    files[table] = strToU8(
      strFromU8(files[table]!).replace('name="Price"', 'name="Unit' + header + 'Price"'),
    )
    files[path] = strToU8(
      strFromU8(files[path]!)
        .replaceAll('[Price]', '[Unit' + ref + 'Price]')
        .replace('>Price<', '>Unit\nPrice<'),
    )
    writeFileSync(out, zipSync(files))
    const edited = await apply(out, [{ op: 'setCell', address: 'M1', value: 'Inventory' }])
    expect(edited.code, edited.stdout).toBe(0)
    expect(part(out, path)).not.toContain('<v>#ERROR!</v>')
    expect(cell(part(out, path)!, 'F1')).toContain(`<f>SUM(T[Unit${ref}Price])</f>`)
    const result = await run(['sheet', 'read', out, '--range', 'F1', '--json'])
    expect(result.json().detail.rows).toEqual([[30]])
  })

  it('sheet read computes a total and its dependent without naming the table on disk', async () => {
    const out = await withTotals()
    const files = unzipSync(readFileSync(out))
    const path = 'xl/worksheets/sheet1.xml'
    const xml = strFromU8(files[path]!)
    files[path] = strToU8(
      xml
        .replace(cell(xml, 'D4'), '<c r="D4"><f>SUBTOTAL(109,[Qty])</f></c>')
        .replace(cell(xml, 'F2'), '<c r="F2"><f>D4*2</f></c>'),
    )
    writeFileSync(out, zipSync(files))
    const before = readFileSync(out)
    const result = await run(['sheet', 'read', out, '--json'])
    expect(result.code, result.stdout).toBe(0)
    const { rows } = result.json().detail
    expect([rows[3][3], rows[1][5]]).toEqual([3, 6])
    expect(readFileSync(out)).toEqual(before)
  })

  it('sheet apply insertRows inherits table formulas, formats and validation', async () => {
    const out = await withTotals()
    const formatted = await apply(out, [
      { op: 'formatRange', range: 'C2:C3', format: { bold: true } },
    ])
    expect(formatted.code, formatted.stdout).toBe(0)
    const path = 'xl/worksheets/sheet1.xml'
    const files = unzipSync(readFileSync(out))
    files[path] = strToU8(
      strFromU8(files[path]!).replace(
        '<tableParts',
        '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="B2:B3"><formula1>0</formula1></dataValidation></dataValidations><tableParts',
      ),
    )
    writeFileSync(out, zipSync(files))
    const result = await apply(out, [{ op: 'insertRows', row: 3, count: 2 }])
    expect(result.code, result.stdout).toBe(0)
    const sheet = part(out, path)!
    expect.soft(sheet).toContain('sqref="B2:B5"')
    for (const row of [3, 4]) {
      expect
        .soft(sheet)
        .toMatch(new RegExp(`<c r="C${row}"[^>]* s="${/r="C2"[^>]* s="(\d+)"/.exec(sheet)![1]}"`))
      expect
        .soft(cell(sheet, `D${row}`))
        .toContain('<f>T[[#This Row],[Qty]]*T[[#This Row],[Price]]</f>')
    }
  })

  it('sheet apply addTableRow above a totals row takes the row into the filter, the calculated column and the total', async () => {
    const out = await withTotals()
    const added = await apply(out, [
      { op: 'addTableRow', tableName: 'T' },
      { op: 'setRange', start: 'A4', values: [['c', 3, 30]] },
      { op: 'addTableRow', tableName: 'T', row: 1, count: 2 },
      { op: 'setRange', start: 'A2', values: [['d', 4, 1]] },
    ])
    expect(added.code, added.stdout).toBe(0)
    const table = part(out, 'xl/tables/table1.xml')!
    expect(table).toMatch(/<table [^>]*ref="A1:D7"/)
    expect(table).toContain('<autoFilter ref="A1:D6"')
    const { rows } = (await run(['sheet', 'read', out, '--json'])).json().detail
    expect(rows.slice(1).map((row: unknown[]) => Number(row[3]))).toEqual([4, 0, 10, 40, 90, 144])
  })

  it('sheet apply addTableRow takes the formula of the row beside it, never of one further away', async () => {
    const out = await withTotals()
    const added = await apply(out, [
      { op: 'setCell', address: 'D2', value: '=B2*C2*0.5' },
      { op: 'addTableRow', tableName: 'T' },
      { op: 'setRange', start: 'A4', values: [['c', 3, 30]] },
      { op: 'setCell', address: 'D3', value: 7 },
      { op: 'addTableRow', tableName: 'T', row: 3 }, // typed above, the standard formula below
      { op: 'setRange', start: 'A4', values: [['d', 4, 1]] },
      { op: 'setCell', address: 'D5', value: 8 },
      { op: 'addTableRow', tableName: 'T' }, // typed above, the totals below
    ])
    expect(added.code, added.stdout).toBe(0)
    const { rows } = (await run(['sheet', 'read', out, '--json'])).json().detail
    expect(rows.slice(1).map((row: unknown[]) => Number(row[3]))).toEqual([5, 7, 4, 8, 0, 24])
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'D6')).not.toContain('<f')
  })

  it('sheet apply deleteTableColumn warns by the headers the batch ends with', async () => {
    const warned = async (ops: object[]) => {
      const r = await apply(await withTotals(), ops)
      expect(r.code, r.stdout).toBe(0)
      return JSON.stringify(r.json().warnings ?? [])
    }
    const cut = { op: 'deleteTableColumn', tableName: 'T', column: 3 }
    expect(await warned([{ op: 'setCell', address: 'C1', value: 'Cost' }, cut])).toContain(
      '(#REF!): sales!E1, sales!C2, sales!C3',
    )
    expect(await warned([cut, { op: 'setCell', address: 'B1', value: 'Price' }])).not.toContain(
      'will break',
    )
  })

  it('sheet apply deleteTableColumn warns of the formulas that name the column', async () => {
    const out = await withTotals()
    const cut = await apply(out, [{ op: 'deleteTableColumn', tableName: 'T', column: 3 }])
    expect(cut.code, cut.stdout).toBe(0)
    expect(cut.json().warnings.map((w: { message: string }) => w.message)).toEqual([
      'Formulas reference deleted targets and will break (#REF!): sales!E1, sales!C2, sales!C3',
    ])
    const quiet = await apply(out, [{ op: 'deleteTableColumn', tableName: 'T', column: 1 }])
    expect(JSON.stringify(quiet.json().warnings ?? [])).not.toContain('will break')
  })

  it('sheet read finds a table by an absolute relationship target', async () => {
    const out = await book()
    expect((await apply(out, [{ op: 'addTable', range: 'A1:C4', name: 'Sales' }])).code).toBe(0)
    const files = unzipSync(readFileSync(out))
    const rels = 'xl/worksheets/_rels/sheet1.xml.rels'
    files[rels] = strToU8(strFromU8(files[rels]!).replace('../tables/', '/xl/tables/'))
    writeFileSync(out, zipSync(files))
    expect(part(out, rels)).toContain('Target="/xl/tables/table1.xml"')
    expect((await features(out)).tables).toEqual([{ name: 'Sales', range: 'A1:C4', filter: 'on' }])
    const grown = await apply(out, [{ op: 'addTableRow', tableName: 'Sales' }])
    expect(grown.code, grown.stdout).toBe(0)
    expect(part(out, 'xl/tables/table1.xml')).toContain('ref="A1:C5"')
  })

  it('sheet apply grows a table by a column at its left edge', async () => {
    const out = await book()
    expect((await apply(out, [{ op: 'addTable', range: 'A1:C4', name: 'Sales' }])).code).toBe(0)
    const first = await apply(out, [
      { op: 'addTableColumn', tableName: 'Sales', column: 1, columnName: 'Code' },
    ])
    expect(first.code, first.stdout).toBe(0)
    const table = part(out, 'xl/tables/table1.xml')!
    expect(table).toContain('ref="A1:D4"')
    expect(table).toContain('<autoFilter ref="A1:D4"/>')
    expect(table).toMatch(/<tableColumns count="4"><tableColumn id="\d+" name="Code"\/>/)
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(cell(sheet, 'A1')).toBeTruthy()
    expect(cell(sheet, 'C4')).toContain('200')
    expect((await features(out)).tables).toEqual([{ name: 'Sales', range: 'A1:D4', filter: 'on' }])
  })

  it("sheet apply deletes a file's own table", async () => {
    const out = await book()
    expect((await apply(out, [{ op: 'addTable', range: 'A1:C4', name: 'Sales' }])).code).toBe(0)
    const read = await apply(out, [{ op: 'setFormula', address: 'E1', formula: '=SUM(Sales[q1])' }])
    expect(read.code, read.stdout).toBe(0)
    const refused = await apply(out, [{ op: 'deleteTable', tableName: 'Sales' }])
    expect(refused.code).toBe(1)
    expect(refused.json().message).toContain('reads table "Sales"')

    expect((await apply(out, [{ op: 'clearCell', address: 'E1' }])).code).toBe(0)
    const removed = await apply(out, [{ op: 'deleteTable', tableName: 'Sales' }])
    expect(removed.code, removed.stdout).toBe(0)
    expect(part(out, 'xl/tables/table1.xml')).toBeUndefined()
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).not.toContain('tablePart')
    expect(cell(sheet, 'B4')).toContain('200')
    expect(part(out, '[Content_Types].xml')).not.toContain('table1.xml')
    expect((await features(out)).tables).toEqual([])
  })

  it('sheet read lists the shapes in a group without its frame', async () => {
    const out = await book()
    await apply(out, [{ op: 'addShape', shapeType: 'rect', anchorCell: 'A8', text: 'Draft' }])
    const open = XlsxEngine.prototype.open
    const engine = vi.spyOn(XlsxEngine.prototype, 'open').mockImplementationOnce(function (
      this: XlsxEngine,
      ...args
    ) {
      const wb = open.call(this, ...args)
      wb.visuals.push({ ...wb.visuals[0], id: 'group', kind: 'group' })
      return wb
    })
    onTestFinished(() => engine.mockRestore())
    expect((await features(out)).visuals).toMatchObject([{ kind: 'shape', text: 'Draft' }])
  })

  it("sheet apply edits and deletes a file's own shape and visuals", async () => {
    const out = await book()
    const added = await apply(out, [
      { op: 'addChart', chartType: 'column', dataRange: 'A1:C4', anchorCell: 'E2' },
      { op: 'addShape', shapeType: 'rect', anchorCell: 'A8', text: 'Draft' },
    ])
    expect(added.code, added.stdout).toBe(0)
    const listed = await features(out)
    const shape = listed.visuals.find((v: { kind: string }) => v.kind === 'shape')
    expect(shape).toMatchObject({ anchor: 'A8', text: 'Draft' })
    const chart = listed.charts[0]

    const edited = await apply(out, [
      { op: 'editShape', visualId: shape.id, text: 'Final\nsigned', fillColor: '#FFCC00' },
      { op: 'editShape', visualId: shape.id, anchorCell: 'B10' },
    ])
    expect(edited.code, edited.stdout).toBe(0)
    let drawing = part(out, 'xl/drawings/drawing1.xml')!
    expect(drawing).toContain('<a:t>Final</a:t>')
    expect(drawing).toContain('<a:t>signed</a:t>')
    expect(drawing).not.toContain('Draft')
    expect(drawing).toContain('<a:srgbClr val="FFCC00"/>')
    const moved = (await features(out)).visuals.find((v: { id: string }) => v.id === shape.id)
    expect(moved).toMatchObject({ anchor: 'B10', text: 'Final\nsigned' })

    const notShape = await apply(out, [{ op: 'editShape', visualId: chart.id, text: 'x' }])
    expect(notShape.code).toBe(1)
    expect(notShape.json().message).toContain('not a shape')

    const deleted = await apply(out, [
      { op: 'deleteVisual', visualId: chart.path },
      { op: 'deleteVisual', visualId: shape.id },
    ])
    expect(deleted.code, deleted.stdout).toBe(0)
    expect(part(out, 'xl/charts/chart1.xml')).toBeUndefined()
    drawing = part(out, 'xl/drawings/drawing1.xml') ?? ''
    expect(drawing).not.toContain('Final')
    const left = await features(out)
    expect(left.charts).toEqual([])
    expect(left.visuals).toEqual([])
    const gone = await apply(out, [{ op: 'deleteVisual', visualId: shape.id }])
    expect(gone.code).toBe(1)
    expect(gone.json().message).toContain('no visual')
  })
})

it('sheet apply fills a calculated column in a new table', async () => {
  const out = await book()
  const result = await apply(out, [
    ...[2, 3, 4].map((row) => ({ op: 'setFormula', address: `C${row}`, formula: `=B${row}*2` })),
    { op: 'addTable', range: 'A1:C4', name: 'Sales' },
    { op: 'addTableRow', tableName: 'Sales' },
  ])
  expect(result.code, result.stdout + result.stderr).toBe(0)
  expect(cell(part(out, 'xl/worksheets/sheet1.xml')!, 'C5')).toContain('<f>B5*2</f>')
  const table = part(out, 'xl/tables/table1.xml')!
  expect(table).toContain('ref="A1:C5"')
  expect(table).toContain('<calculatedColumnFormula>B2*2</calculatedColumnFormula>')
})

it('visual ids survive separate saves and stay on their sheet', async () => {
  const out = await book()
  const shape = { op: 'addShape', shapeType: 'rect', anchorCell: 'A8' }
  const added = await apply(out, [
    shape,
    { ...shape, anchorCell: 'B9' },
    { op: 'addSheet', name: 'Other' },
    { ...shape, sheet: 'Other' },
  ])
  expect(added.code, added.stdout).toBe(0)
  const [first, second] = (await features(out)).visuals
  const other = async () =>
    (await run(['sheet', 'read', out, '--sheet', 'Other', '--json'])).json().detail.features
      .visuals[0].id
  const third = await other()
  const wrong = await apply(out, [{ op: 'deleteVisual', visualId: first.id, sheet: 'Other' }])
  expect.soft(wrong.json().message).toContain(third)
  expect((await apply(out, [{ op: 'deleteVisual', visualId: first.id }])).code).toBe(0)
  expect((await features(out)).visuals.map((v: { id: string }) => v.id)).toEqual([second.id])
  expect((await apply(out, [{ op: 'deleteVisual', visualId: second.id }])).code).toBe(0)
  expect(await other()).toBe(third)
  expect((await apply(out, [shape])).code).toBe(0)
  expect([first.id, second.id]).not.toContain((await features(out)).visuals[0].id)
})
