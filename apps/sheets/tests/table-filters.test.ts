// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filters of a sheet and its tables: several of them
// on one sheet, of which the grid holds one.
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { TableManager } from '@univerjs/preset-sheets-table'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll, afterEach, expect, it } from 'vitest'
import { readSheetFeatures } from '../src/renderer/ai/workbook-readers'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { SHEET, tablePart, withTables } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

const STACKED: [string, string] = ['A1:B5', 'A7:B10']
const BESIDE: [string, string] = ['A1:B10', 'C1:D10']

const open = async (bytes: Uint8Array) => (f = await editWorkbook(client, bytes, 0, { rows: true }))
const criteria = (tableName: string, column: string, ...values: string[]) => ({
  op: 'set_filter_criteria' as const,
  sheetId: 'data',
  tableName,
  column,
  values,
})
const run = async (...ops: WorkbookOperation[]) =>
  expect(await f.runOps(ops)).toMatchObject({ ok: true })
const hidden = () =>
  Array.from({ length: 12 }, (_, row) => row + 1).filter(
    (row) => !f.worksheet.getSheet().getRowVisible(row - 1),
  )
const inGrid = () => f.worksheet.getFilter()?.getRange().getA1Notation()
const select = async (address: string) => {
  f.workbook.setActiveSheet(f.worksheet)
  f.worksheet.setActiveRange(f.worksheet.getRange(address))
}
async function saved() {
  const { parts, bytes, result } = await f.saved()
  const rows = [...parts[SHEET]!.matchAll(/<row [^>]*?\br="(\d+)"[^>]*>/g)]
  return {
    bytes,
    result,
    one: parts[tablePart(0)]!,
    two: parts[tablePart(1)]!,
    sheet: parts[SHEET]!,
    hidden: rows.filter(([row]) => /\bhidden="(1|true)"/.test(row)).map(([, n]) => Number(n)),
  }
}

it('two tables of a sheet keep their own filters: set, saved, opened again, one cleared', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '20'), criteria('Two', 'A', '80', '90'))
  expect(hidden()).toEqual([3, 4, 5, 10])
  const { bytes, one, two, hidden: inFile } = await saved()
  expect(one).toContain('<filter val="20"/>')
  expect(two).toContain('<filter val="90"/>')
  expect(inFile).toEqual([3, 4, 5, 10])
  f.dispose()
  await open(bytes)
  expect(hidden()).toEqual([3, 4, 5, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'One' })
  expect(hidden()).toEqual([10])
  const cleared = await saved()
  expect(cleared.one).not.toContain('<filterColumn')
  expect(cleared.one).toContain('<autoFilter ref="A1:B5"')
  expect(cleared.two).toContain('<filter val="90"/>')
  expect(cleared.hidden).toEqual([10])
})

it('of two tables side by side, Clear in one leaves the rows the other hides', async () => {
  await open(withTables(BESIDE))
  await run(criteria('One', 'A', '20', '30', '40'), criteria('Two', 'C', '32', '42', '52'))
  expect(hidden()).toEqual([2, 5, 6, 7, 8, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'One' })
  expect(hidden()).toEqual([2, 6, 7, 8, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'Two' })
  expect(hidden()).toEqual([])
  expect((await saved()).hidden).toEqual([])
})

it('the grid has the filter of the table the selection is in, which is no edit', async () => {
  await open(withTables(STACKED))
  expect(inGrid()).toBe('A1:B5')
  await select('B8')
  expect(inGrid()).toBe('A7:B10')
  await select('D3')
  expect(inGrid()).toBe('A7:B10')
  await select('A2')
  expect(inGrid()).toBe('A1:B5')
  expect((await saved()).result).toBe('unchanged')
})

it('an Undo and a Redo go to the filter of their table, whichever is in the grid', async () => {
  await open(withTables(STACKED))
  await select('A2')
  await f.command('sheet.command.set-filter-criteria', {
    col: 0,
    criteria: { colId: 0, filters: { filters: ['20'] } },
  })
  expect(hidden()).toEqual([3, 4, 5])
  await select('A8')
  await f.command('univer.command.undo')
  expect(hidden()).toEqual([])
  await select('A8')
  await f.command('univer.command.redo')
  expect(hidden()).toEqual([3, 4, 5])
  const { one, two } = await saved()
  expect(one).toContain('<filter val="20"/>')
  expect(two).not.toContain('<filterColumn')
})

it('a colour or dynamic criterion stays in the file until its column is changed', async () => {
  const colour = '<filterColumn colId="1"><colorFilter dxfId="0"/></filterColumn>'
  await open(withTables(STACKED, [colour, colour]))
  await run(criteria('One', 'A', '20'), criteria('Two', 'B', '81'))
  const { one, two } = await saved()
  expect(one).toContain(colour)
  expect(one).toContain('<filter val="20"/>')
  expect(two).not.toContain('colorFilter')
  expect(two).toContain('<filter val="81"/>')
})

it('a filter that waits moves with an inserted row and hides anew when it is reapplied', async () => {
  await open(withTables(STACKED))
  await run(criteria('Two', 'A', '80'), criteria('One', 'A', '20'))
  await run({ op: 'insert_rows', sheetId: 'data', row: 1, count: 1 })
  expect(hidden()).toEqual([4, 5, 6, 10, 11])
  await run({ op: 'set_cell', sheetId: 'data', address: 'A10', value: 80 })
  await run({ op: 'reapply_filter', sheetId: 'data' })
  expect(hidden()).toEqual([4, 5, 6, 11])
  const { two, hidden: inFile } = await saved()
  expect(two).toContain('<autoFilter ref="A8:B11">')
  expect(inFile).toEqual([4, 5, 6, 11])
})

it("the sheet's own filter and a table's are apart: the one goes, the other stays", async () => {
  const own = '<autoFilter ref="D1:D10"/>'
  await open(withTables(STACKED, ['', ''], own))
  expect(inGrid()).toBe('D1:D10')
  await run(criteria('One', 'A', '20', '30'), {
    op: 'set_filter_criteria',
    sheetId: 'data',
    column: 'D',
    values: ['23', '83'],
  })
  expect(hidden()).toEqual([3, 4, 5, 6, 7, 9, 10])
  await run({ op: 'clear_filter', sheetId: 'data' })
  expect(hidden()).toEqual([4, 5])
  const { one, sheet, hidden: inFile } = await saved()
  expect(sheet).not.toContain('<autoFilter')
  expect(one).toContain('<filter val="30"/>')
  expect(inFile).toEqual([4, 5])
})

const rowsOf = (from: number, to: number) => ({
  range: { startRow: from - 1, endRow: to - 1, startColumn: 0, endColumn: 25, rangeType: 1 },
})
const choose = (col: number, ...filters: string[]) =>
  f.command('sheet.command.set-filter-criteria', {
    col,
    criteria: { colId: col, filters: { filters } },
  })
const undo = () => f.command('univer.command.undo')
const numbers = (column: number) =>
  Array.from({ length: 10 }, (_, row) => f.worksheet.getSheet().getCellRaw(row, column)?.v ?? null)

it("the Undo of a row inserted in a table leaves the sheet's own filter where it is", async () => {
  const own = `<autoFilter ref="D1:D10"><filterColumn colId="0"><filters>${[23, 33, 83, 93].map((n) => `<filter val="${n}"/>`).join('')}</filters></filterColumn></autoFilter>`
  await open(withTables(STACKED, ['', ''], own))
  await run(criteria('Two', 'A', '80'))
  const before = hidden()
  await select('A8')
  await f.command('sheet.command.insert-row', { ...rowsOf(8, 8), direction: 0 })
  await undo()
  expect(hidden()).toEqual(before)
  await select('A8')
  expect(inGrid()).toBe('A7:B10')
  await select('D3')
  expect(inGrid()).toBe('D1:D10')
  const { one, two, sheet, hidden: inFile } = await saved()
  expect(sheet).toContain('<autoFilter ref="D1:D10">')
  expect(two).toMatch(/<autoFilter ref="A7:B10"><filterColumn colId="0"><filters><filter val="80"/)
  expect(one).not.toContain('<filterColumn')
  expect(inFile).toEqual(before)
})

it.each(['A2', 'A8'])(
  'rows deleted and cells cleared leave the rows a table hides, with %s selected last',
  async (last) => {
    await open(withTables(STACKED))
    await run(criteria('One', 'A', '20', '50'))
    await select(last)
    await select('A2:D5')
    await f.command('sheet.command.clear-selection-content')
    expect(numbers(2).slice(0, 5)).toEqual([12, null, 32, 42, null])
    await undo()
    await select(last)
    await f.command('sheet.command.remove-row', rowsOf(2, 5))
    expect(numbers(2).slice(0, 4)).toEqual([12, 32, 42, 62])
  },
)

it('SUBTOTAL leaves out the rows of every filter, whichever is in the grid', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '20'))
  const filtered = () =>
    Array.from({ length: 10 }, (_, row) => row + 1).filter((row) =>
      f.worksheet.getSheet().getRowFiltered(row - 1),
    )
  for (const cell of ['A2', 'A8', 'D9', 'A3']) {
    await select(cell)
    expect(filtered(), cell).toEqual([3, 4, 5])
  }
})

it.each(['', '<autoFilter ref="D1:D10"/>'])(
  'a deleted table takes its filter with it, and its Undo brings it back (own filter: "%s")',
  async (own) => {
    const mine = { sheetId: 'data', name: 'Mine', tableName: 'Mine' }
    await open(madeWorkbook(own))
    await run(
      { op: 'add_table', range: 'A1:B8', ...mine },
      {
        op: 'set_filter_criteria',
        sheetId: 'data',
        tableName: 'Mine',
        column: 'A',
        values: ['20'],
      },
    )
    expect(hidden()).toEqual([3, 4, 5, 6, 7, 8])
    await run({ op: 'delete_table', ...mine })
    expect(hidden()).toEqual([])
    const { sheet, hidden: inFile } = await saved()
    expect(inFile).toEqual([])
    expect(sheet).not.toContain('<filterColumn')
    expect(sheet.includes('<autoFilter')).toBe(own !== '')
    await undo()
    expect(hidden()).toEqual([3, 4, 5, 6, 7, 8])
  },
)

it("the filter of a table made in this session is saved as the table's, also after a row went", async () => {
  await open(madeWorkbook())
  await run(
    { op: 'delete_rows', sheetId: 'data', row: 9, count: 1 },
    { op: 'add_table', sheetId: 'data', name: 'Mine', range: 'A1:B5' },
    criteria('Mine', 'A', '20'),
  )
  const { one, sheet, hidden: inFile } = await saved()
  expect(one).toContain('<filter val="20"/>')
  expect(sheet).not.toContain('<autoFilter')
  expect(inFile).toEqual([3, 4, 5])
})

it('a table made in this session keeps its filter to its rows: typed below, a part of it selected, a row inserted', async () => {
  await open(madeWorkbook())
  await run(
    { op: 'add_table', sheetId: 'data', name: 'Mine', range: 'A1:B5' },
    criteria('Mine', 'A', '20'),
  )
  f.worksheet.getRange('A6').setValue(1)
  await f.command('sheet.command.set-filter-range', {
    range: f.worksheet.getRange('A1:B3').getRange(),
  })
  await run({ op: 'insert_rows', sheetId: 'data', row: 3, count: 1 })
  await run(criteria('Mine', 'A', '20', '30'))
  expect(inGrid()).toBe('A1:B6')
  expect(hidden()).toEqual([3, 5, 6])
  const { one, hidden: inFile } = await saved()
  expect(one).toContain('<autoFilter ref="A1:B6">')
  expect(inFile).toEqual([3, 5, 6])
})

it('a refused table move leaves Undo to clear the filter', async () => {
  await open(withTables(STACKED))
  await choose(0, '20')
  const range = f.worksheet.getRange('A1:C6').getRange()
  await f.command('sheet.command.move-range', {
    fromRange: range,
    toRange: range,
    fromSubUnitId: 'data',
    toSubUnitId: 'total',
  })
  expect(f.messages.at(-1)).toContain('Use Copy')
  expect(hidden()).toEqual([3, 4, 5])
  await undo()
  expect(hidden()).toEqual([])
})

it('a table shows filter buttons on the screen when the file has them on, or once it gets a filter', async () => {
  const files = unzipSync(withTables(STACKED))
  const off = strFromU8(files[tablePart(0)]!).replace(/<autoFilter.*<\/autoFilter>/, '')
  files[tablePart(0)] = strToU8(off)
  await open(zipSync(files))
  const buttons = () =>
    f.runtime.univer
      .__getInjector()
      .get(TableManager)
      .getSheetFilterRangeWithState(f.workbook.getId(), 'data')
      .map(({ range }) => range.startRow + 1)
  expect(buttons()).toEqual([7])
  await run({ op: 'set_filter', sheetId: 'data', range: 'A1:B5' })
  expect(buttons()).toEqual([1, 7])
})

it('a choice after a row was inserted hides no row by what another column hid before', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'B', '21', '31', '41'))
  await run({ op: 'insert_rows', sheetId: 'data', row: 1, count: 1 })
  await run(criteria('One', 'A', '20', '30', '40', '50'))
  expect(hidden()).toEqual([6])
})

it('a duplicated sheet has the filters of all its tables, on screen and in the file', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '20'), criteria('Two', 'A', '80', '90'))
  await run({ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' })
  const copy = f.workbook.getSheetByName('Copy')!.getSheet()
  expect([2, 3, 4, 5, 8, 9, 10].filter((row) => !copy.getRowVisible(row - 1))).toEqual([
    3, 4, 5, 10,
  ])
  const { parts } = await f.saved()
  const [one, two] = [3, 4].map((n) => parts[`xl/tables/table${n}.xml`]!)
  expect(one).toContain('<filter val="20"/>')
  expect(two).toContain('<filter val="90"/>')
  expect(parts['xl/worksheets/sheet3.xml']!.match(/<row [^>]*hidden="1"/g)).toHaveLength(4)
})

it.each(['C2', 'A2'])(
  'a duplicated sheet takes a new table with its filter and formulas: %s selected',
  async (cell) => {
    await open(withTables(STACKED))
    await run(
      criteria('One', 'A', '20', '30'),
      { op: 'add_table', sheetId: 'data', name: 'Mine', range: 'C1:D8' },
      criteria('Mine', 'C', '32', '42'),
    )
    f.worksheet.getRange('F1').setValue({ f: '=SUM(Mine[13])' })
    await select(cell)
    const before = hidden()
    expect(before).toEqual([2, 4, 5, 6, 7, 8])
    await run({ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' })
    const copy = f.workbook.getSheetByName('Copy')!
    const { bytes, parts } = await f.saved()
    expect(f.workbook.getTableInfoByName('Mine_2')?.subUnitId).toBe(copy.getSheetId())
    expect(copy.getRange('F1').getFormula()).toBe('=SUM(Mine_2[13])')
    expect(parts[SHEET]).toContain('<f>SUM(Mine[13])</f>')
    expect(parts['xl/worksheets/sheet3.xml']).toContain('<f>SUM(Mine_2[13])</f>')
    f.workbook.setActiveSheet(copy)
    for (const at of ['C2', 'A2', 'C2']) {
      copy.setActiveRange(copy.getRange(at))
      expect(copy.getFilter()?.getRange().getA1Notation()).toBe(at === 'C2' ? 'C1:D8' : 'A1:B5')
    }
    f.dispose()
    f = await editWorkbook(client, bytes, 1, { rows: true })
    expect(f.state.file.sheets[0]!.tables.find((t) => t.name === 'Mine_2')).toMatchObject({
      range: { startRow: 0, endRow: 7, startColumn: 2, endColumn: 3 },
      autoFilterXml: expect.stringContaining('val="32"'),
    })
    expect(hidden()).toEqual(before)
  },
)

it('a table created on a copy reopens with its filter and formula', async () => {
  await open(madeWorkbook())
  await run({ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' })
  const copy = f.workbook.getSheetByName('Copy')!
  const sheetId = copy.getSheetId()
  await run(
    { op: 'add_table', sheetId, name: 'Local', range: 'A1:B5' },
    { ...criteria('Local', 'A', '20'), sheetId },
  )
  copy.getRange('F1').setValue({ f: '=SUM(Local[11])' })
  const { bytes, parts } = await f.saved()
  expect(parts['xl/worksheets/sheet3.xml']).toContain('<f>SUM(Local[11])</f>')
  f.dispose()
  f = await editWorkbook(client, bytes, 1, { rows: true })
  expect(f.state.file.sheets[0]!.tables[0]).toMatchObject({
    name: 'Local',
    range: { startRow: 0, endRow: 4, startColumn: 0, endColumn: 1 },
    autoFilterXml: expect.stringContaining('val="20"'),
  })
  expect(hidden()).toEqual([3, 4, 5])
})

it('the Undo of a dragged table brings its filter back with it, and leaves no second one', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '30'), criteria('Two', 'A', '80'))
  const block = (startColumn: number) => ({
    startRow: 0,
    endRow: 4,
    startColumn,
    endColumn: startColumn + 1,
  })
  await f.command('sheet.command.move-range', { fromRange: block(0), toRange: block(4) })
  await select('E2')
  await choose(4, '20')
  await undo()
  await undo()
  expect(hidden()).toEqual([2, 4, 5, 9, 10])
  const { one, sheet } = await saved()
  expect(sheet).not.toContain('<autoFilter')
  expect(one).toMatch(/<autoFilter ref="A1:B5">.*<filter val="30"\/>/)
})

it('Clear leaves a row that was hidden by hand, also after a look at another table', async () => {
  await open(withTables(STACKED))
  await run(criteria('One', 'A', '20', '30'))
  f.worksheet.hideRows(2, 1)
  await select('A8')
  await select('A2')
  await f.command('sheet.command.clear-filter-criteria')
  expect(hidden()).toEqual([3])
})

it('a table that was only looked at stays as the file has it', async () => {
  const rich =
    '<filterColumn colId="0"><filters calendarType="gregorian"><filter val="80"/></filters></filterColumn>'
  await open(withTables(STACKED, ['', rich]))
  await select('A8')
  await select('A2')
  await choose(0, '20')
  expect((await saved()).two).toContain(rich)
})

it("side by side, Clear in one table leaves the rows the other's colour hides", async () => {
  const colour = '<filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn>'
  const values = [20, 30, 40, 50].map((n) => `<filter val="${n}"/>`).join('')
  const listed = `<filterColumn colId="0"><filters>${values}</filters></filterColumn>`
  const bytes = unzipSync(withTables(BESIDE, [listed, colour]))
  const rows = strFromU8(bytes[SHEET]!)
  bytes[SHEET] = strToU8(rows.replace(/<row r="(3|4|[6-9]|10)"/g, '$& hidden="1"'))
  await open(zipSync(bytes))
  await run({ op: 'clear_filter', sheetId: 'data', tableName: 'One' })
  expect(hidden()).toEqual([3, 4])
  expect((await saved()).hidden).toEqual([3, 4])
})

it('an op that several tables fit is refused with their names, and the assistant reads them all', async () => {
  await open(withTables(STACKED))
  const refused = await f.runOps([
    { op: 'set_filter_criteria', sheetId: 'data', column: 'A', values: ['20'] },
  ])
  expect(JSON.stringify(refused)).toMatch(/give tableName: .*One.*Two/)
  expect(hidden()).toEqual([])
  await run(criteria('Two', 'A', '80'))
  const report = readSheetFeatures(
    {
      univerRef: { current: f.runtime },
      lazyWorkbookRef: { current: f.state },
      adapterRef: { current: null as never },
    },
    'data',
  )
  expect(report).toContain('Filter of table One: A1:B5 (no column criteria)')
  expect(report).toContain('Filter of table Two: A7:B10;A keeps [80]')
})
