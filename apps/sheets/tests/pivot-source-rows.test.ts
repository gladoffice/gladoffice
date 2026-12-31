// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: rows inserted in the source of one
// that stands on another sheet.
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest'
import { t } from '../src/renderer/i18n/locale'
import {
  findPivotAt,
  pivotEditTarget,
  refreshPivotTables,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { handleEditPivotApply } from '../src/renderer/pivot-dialog-actions'
import { pivotDefinition, sheetPivots } from '../src/renderer/sheet-pivots'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
let ctx: PivotActionContext
afterEach(() => f.dispose())

/** The workbook in the grid, with its second sheet in the list, which the harness leaves out. */
async function open(bytes: Uint8Array, more = {}) {
  f = await editWorkbook(client, bytes)
  const { file } = f.state
  const other = { id: 'total', name: 'Other', pivotTables: [], pivotRanges: [], tables: [] }
  ;(file.sheets as unknown[]).push({ ...file.sheets[0]!, ...other, ...more })
  ctx = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    slicers: [],
    setSlicers: () => {},
    timelines: [],
    setTimelines: () => {},
    openFieldPicker: () => {},
    setMessage: () => {},
    setPendingEdits: () => {},
    refreshLazyVisuals: () => {},
  }
}

/** Sum of Sales by Region at F1 of Other, from A1:C5 of Data. */
beforeEach(async () => {
  await open(madeWorkbook())
  f.worksheet.getRange('A1:C5').setValues([
    ['Region', 'Rep', 'Sales'],
    ['East', 'Ann', 1],
    ['East', 'Bob', 2],
    ['West', 'Ann', 4],
    ['West', 'Cy', 8],
  ])
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      targetSheetId: 'total',
      sourceRange: 'A1:C5',
      targetCell: 'F1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
})

const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
const path = 'xl/pivotTables/pivotTable1.xml'
const insert = async (row: number) =>
  expect((await f.runOps([{ op: 'insert_rows', sheetId: 'data', row, count: 1 }])).ok).toBe(true)
const byAssistant = (column: string) =>
  f.runOps([{ op: 'delete_cols', sheetId: 'data', column, count: 1 }], null, false)
const source = () => pivotDefinition(f.state, sheetPivots(f.state, 'total')[0]!.path)?.sourceRef
const savedSource = async () =>
  /<worksheetSource\b[^>]*\bref="([^"]+)"/.exec((await f.saved()).parts[CACHE]!)?.[1]
const refreshed = () => {
  refreshPivotTables(ctx, 'total')
  const values = f.sheet('total').getRange('G2:G5').getValues()
  return values.flatMap(([value]) => value ?? [])
}
/** The workbook saved and opened again: the PivotTable is one of the file. */
async function reopened() {
  const { bytes, parts } = await f.saved()
  f.dispose()
  const definition = parsePivotDefinition(parts[path]!, parts[CACHE]!)
  const { outputRef, name } = definition
  await open(bytes, {
    pivotTables: [{ path, cachePath: CACHE, outputRef, name }],
    pivotRanges: [{ startRow: 0, endRow: 3, startColumn: 5, endColumn: 6 }],
  })
  return () => f.state.pivotDefinitions.set(path, definition)
}

it('rows inserted in the source of a new PivotTable on another sheet are read by Refresh and the file, and Undo takes them back', async () => {
  await insert(4)
  await insert(1)
  expect(source()).toBe('A2:C7')
  for (const ref of ['A1:C6', 'A1:C5']) {
    await f.command('univer.command.undo')
    expect(source()).toBe(ref)
  }
  expect(await savedSource()).toBe('A1:C5')
  await f.command('univer.command.redo')
  expect(source()).toBe('A1:C6')
  f.worksheet.getRange('A4:C4').setValues([['East', 'Di', 16]])
  expect(refreshed()).toEqual([19, 12, 31])
  const { parts } = await f.saved()
  expect(parts[CACHE]).toContain('ref="A1:C6"')
  expect(parts['xl/pivotCache/pivotCacheRecords1.xml']).toContain('count="5"')
})

it("rows inserted in the source of the file's PivotTable go into its definition and its cache once", async () => {
  ;(await reopened())()
  // as the ribbon does
  f.worksheet.insertRowsBefore(2, 1)
  expect(f.messages).toEqual([])
  f.worksheet.getRange('A3:C3').setValues([['North', 'Di', 16]])
  expect(source()).toBe('A1:C6')
  // a new member, so that Refresh takes a new definition over
  expect(refreshed()).toEqual([3, 12, 16, 31])
  expect(refreshed()).toEqual([3, 12, 16, 31])
  expect(source()).toBe('A1:C6')
  expect(await savedSource()).toBe('A1:C6')
  // Edit PivotTable writes the cache anew with the area as it is now
  const at = { startRow: 1, endRow: 1, startColumn: 5, endColumn: 5 }
  const target = pivotEditTarget(f.state, f.runtime, findPivotAt(f.state, 'total', at)!)
  if ('refusal' in target) throw new Error(target.refusal)
  ctx.pivotEditContextRef.current = target.context
  const layout = {
    ...target.seed.initial,
    sourceRange: 'A1:C6',
    rowFieldIndices: [1],
    groupings: [],
    labelFilters: [],
    valueFilters: [],
  }
  expect(handleEditPivotApply(ctx, layout as never)).toBeNull()
  expect(await savedSource()).toBe('A1:C6')
  await insert(5)
  expect(await savedSource()).toBe('A1:C7')
  f.worksheet.deleteRows(2, 1)
  expect(await savedSource()).toBe('A1:C6')
  // the header row and the last row of data stay
  f.worksheet.deleteRows(0, 1)
  expect(f.messages).toEqual([t('appPivotSourceStays')])
  const removal = await f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 2, count: 5 }])
  expect(removal.ok).toBe(false)
  expect(await savedSource()).toBe('A1:C6')
})

it('cells that move alone leave the source, on screen and in the file alike', async () => {
  ;(await reopened())()
  const [fromRange, toRange] = ['A1:C5', 'A21:C25'].map((at) => f.worksheet.getRange(at).getRange())
  await f.command('sheet.command.move-range', { fromRange, toRange })
  expect(f.worksheet.getRange('A21').getValue()).toBe('Region')
  expect([source(), await savedSource()]).toEqual(['A1:C5', 'A1:C5'])
  await insert(40)
  expect([source(), await savedSource()]).toEqual(['A1:C5', 'A1:C5'])
})

it('a source written as whole columns is read after rows were inserted', async () => {
  ;(await reopened())()
  const definition = f.state.pivotDefinitions.get(path)!
  f.state.pivotDefinitions.set(path, { ...definition, sourceRef: 'A:C' })
  await insert(3)
  expect(source()).toBe('A:C')
})

it("lines are not deleted on the sheet of a table that the file's PivotTable reads by its name", async () => {
  const define = await reopened()
  const { parts } = await f.saved()
  const cache = parts[CACHE]!.replace(/<worksheetSource\b[^>]*>/, '<worksheetSource name="SALES"/>')
  define()
  f.state.pivotDefinitions.set(path, parsePivotDefinition(parts[path]!, cache))
  const range = { startRow: 0, endRow: 4, startColumn: 0, endColumn: 2 }
  Object.assign(f.state.file.sheets[0]!, { tables: [{ name: 'Sales', range, headerRowCount: 1 }] })
  f.worksheet.deleteRows(0, 1)
  expect(f.messages).toEqual([t('appPivotSourceStays')])
  const removal = await f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 30, count: 1 }])
  expect(removal.ok).toBe(true)
  const used = await byAssistant('C')
  expect(JSON.stringify(used)).toContain('uses Sales')
  await insert(3)
})

it('columns put in and taken out of the source are read by their headers, and Undo gives all back', async () => {
  const lines = async (op: object) =>
    expect((await f.runOps([{ sheetId: 'data', ...op } as never])).ok).toBe(true)
  await lines({ op: 'insert_cols', column: 'B', count: 1 })
  await lines({ op: 'delete_cols', column: 'C', count: 1 })
  expect(source()).toBe('A1:C5')
  f.worksheet.getRange('C2').setValue(101)
  expect(refreshed()).toEqual([103, 12, 115])
  // the field that is gone keeps its name in the cache, and Excel drops it at its next refresh
  const { parts } = await f.saved()
  expect(parts[CACHE]).toMatch(/name="Region".*name="Rep".*name="Sales"/s)
  expect(parts['xl/pivotCache/pivotCacheRecords1.xml']).toMatch(/<m\/><n v="101"\/>/)
  for (let step = 0; step < 4; step++) await f.command('univer.command.undo')
  expect(source()).toBe('A1:C5')
  expect(f.worksheet.getRange('A1:C1').getValues()).toEqual([['Region', 'Rep', 'Sales']])
  expect(refreshed()).toEqual([3, 12, 15])
})

it('a column whose field a PivotTable uses goes only after the question, from a new one and one of the file', async () => {
  const asked: string[] = []
  let answer = false
  f.chrome.confirm = async (message) => (asked.push(message), answer)
  const remove = async () => {
    try {
      f.worksheet.deleteColumns(2, 1)
    } catch {
      // the command was held back for the question
    }
    await settle()
  }
  await remove()
  expect(asked).toEqual([t('appPivotFieldGoesAsk', { pivot: 'Pivot1', fields: 'Sales' })])
  expect(source()).toBe('A1:C5')
  answer = true
  await remove()
  expect(source()).toBe('A1:B5')
  expect(refreshed).toThrow('no column "Sales"')
  await f.command('univer.command.undo')
  expect(source()).toBe('A1:C5')
  expect(refreshed()).toEqual([3, 12, 15])
  // the assistant has nobody to ask
  const used = await byAssistant('A')
  expect(JSON.stringify(used)).toContain('Pivot1')
  ;(await reopened())()
  await f.runOps([{ op: 'delete_cols', sheetId: 'data', column: 'B', count: 1 }])
  expect([source(), await savedSource()]).toEqual(['A1:B5', 'A1:B5'])
  expect(refreshed()).toEqual([3, 12, 15])
  await f.command('univer.command.undo')
  await f.command('univer.command.undo')
  expect([source(), await savedSource()]).toEqual(['A1:C5', 'A1:C5'])
})

it('the last columns of a source stay', async () => {
  f.worksheet.deleteColumns(0, 3)
  expect(f.messages).toEqual([t('appPivotSourceStays')])
  expect([source(), await savedSource()]).toEqual(['A1:C5', 'A1:C5'])
})

it('Edit PivotTable is refused after a column was put in when another PivotTable shares the data', async () => {
  ;(await reopened())()
  const tables = f.state.file.sheets.at(-1)!.pivotTables as object[]
  tables.push({ ...tables[0], path: 'second', outputRef: 'J1:K4' })
  const at = { startRow: 1, endRow: 1, startColumn: 5, endColumn: 5 }
  const target = () => pivotEditTarget(f.state, f.runtime, findPivotAt(f.state, 'total', at)!)
  expect(target()).toHaveProperty('seed')
  await f.runOps([{ op: 'insert_cols', sheetId: 'data', column: 'C', count: 1 }])
  expect(target()).toMatchObject({ refusal: 'appPivotEditUnsupported' })
})

it('a definition that comes after rows were inserted reads the moved source', async () => {
  const define = await reopened()
  await insert(1)
  define()
  expect(source()).toBe('A2:C6')
  await f.command('univer.command.undo')
  expect(source()).toBe('A1:C5')
})

it('Refresh and Undo follow the moved output', async () => {
  ;(await reopened())()
  f.select('A1', 'total')
  const sheet = f.sheet('total')
  const location = async () =>
    (await f.saved()).parts[path]!.match(/<location\b[^>]*ref="([^"]+)"/)![1]
  sheet.insertRowsBefore(0, 2)
  sheet.insertColumnsBefore(0, 1)
  expect(await location()).toBe('G3:H6')
  await f.command('univer.command.undo')
  expect(await location()).toBe('F3:G6')
  await f.command('univer.command.redo')
  f.worksheet.getRange('C2').setValue(10)
  refreshPivotTables(ctx, 'total')
  expect(sheet.getRange('H6').getValue()).toBe(24)
  expect(await location()).toBe('G3:H6')
  sheet.deleteRows(0, 2)
  sheet.deleteColumns(0, 1)
  expect(await location()).toBe('F1:G4')
  expect(sheet.getRange('G4').getValue()).toBe(24)
})

it('two PivotTables move independently with their report filters', async () => {
  const row = (op: 'insert_rows' | 'delete_rows', row: number) =>
    f.runOps([{ op, sheetId: 'total', count: 1, row }])
  const column = (column: string) =>
    f.runOps([{ op: 'insert_cols', sheetId: 'total', count: 1, column }])
  f.select('A1', 'total')
  const added = await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      targetSheetId: 'total',
      sourceRange: 'A1:C5',
      targetCell: 'H10',
      rowFields: ['Region'],
      pageFields: [{ field: 'Rep' }],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  expect(added).toMatchObject({ ok: true })
  expect((await row('insert_rows', 10)).ok).toBe(true)
  expect((await column('H')).ok).toBe(true)
  expect((await row('insert_rows', 12)).ok).toBe(false)
  expect((await row('delete_rows', 11)).ok).toBe(false)
  expect((await column('J')).ok).toBe(false)
  const { parts } = await f.saved()
  expect(parts[path]).toContain('ref="F1:G4"')
  expect(parts['xl/pivotTables/pivotTable2.xml']).toContain('ref="I13:J16"')
  expect(parts['xl/worksheets/sheet2.xml']).toContain('r="I11"')
  expect(f.sheet('total').getRange('I11').getValue()).toBe('Rep')
})
