// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: deleting one, new or the file's.
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import type { PivotFieldPicker, SlicerUiState } from '../src/renderer/panel-models'
import {
  handleCreateSlicer,
  handleOpenSlicerPicker,
  handleRefreshPivot,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { sheetPivots } from '../src/renderer/sheet-pivots'
import { handleInsertChart, type VisualActionContext } from '../src/renderer/visual-actions'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const PIVOT = 'xl/pivotTables/pivotTable1.xml'
const CACHE = 'xl/pivotCache/pivotCacheDefinition1.xml'
const CLEAR = 'sheet.command.clear-selection-content'
let f: Awaited<ReturnType<typeof editWorkbook>>
let slicers: readonly SlicerUiState[]
let picker: PivotFieldPicker

const pivotContext = (): PivotActionContext => ({
  univerRef: f.refs.univerRef,
  lazyWorkbookRef: f.refs.lazyWorkbookRef,
  pivotEditContextRef: { current: null },
  slicers,
  setSlicers: (update) => void (slicers = update(slicers)),
  timelines: [],
  setTimelines: () => {},
  openFieldPicker: (_kind, opened) => void (picker = opened),
  setMessage: () => {},
  setPendingEdits: () => {},
  refreshLazyVisuals: () => {},
})
const open = async (bytes: Uint8Array) => {
  f = await editWorkbook(client, bytes)
  f.ribbon.pivotContext = pivotContext
  slicers = []
}
const cells = (at: string) => f.worksheet.getRange(at).getValues().flat()
const clear = async (at: string) => {
  f.select(at)
  // what the Delete key runs
  await f.command(CLEAR)
}
const left = async () => {
  const { parts } = await f.saved()
  return Object.keys(parts).filter((name) => /pivot/i.test(name))
}

/** Sum of Sales by Region at F1 of the sheet that holds its source, A1:B3. */
beforeEach(async () => {
  await open(madeWorkbook())
  f.worksheet.getRange('A1:B3').setValues([
    ['Region', 'Sales'],
    ['East', 1],
    ['West', 4],
  ])
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'A1:B3',
      targetCell: 'F1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  expect(cells('G4')).toEqual([5])
})
afterEach(() => {
  f.dispose()
  vi.unstubAllGlobals()
})

/** The PivotTable of the saved file, opened again. */
const reopen = async () => {
  const { bytes, parts } = await f.saved()
  f.dispose()
  await open(bytes)
  const definition = parsePivotDefinition(parts[PIVOT]!, parts[CACHE]!)
  f.state.pivotDefinitions.set(PIVOT, definition)
  f.state.file.sheets[0]!.pivotTables[0]!.name = definition.name
}

it('Delete over a whole new PivotTable takes it with its slicer and its chart, as one step', async () => {
  const before = cells('F1:G4')
  f.select('G2')
  const visuals = { ...f.ribbon.visualContext(), pivotContext } as unknown as VisualActionContext
  await handleInsertChart(visuals, 'column')
  await handleOpenSlicerPicker(pivotContext())
  expect(handleCreateSlicer(pivotContext(), picker, 0)).toBeNull()
  await settle()
  const chart = () => f.state.editJournal.visualAdds[0]!.chart!.pivotTable
  const there = () => [sheetPivots(f.state, 'data').length, slicers.length, chart()]
  const all = there()
  expect(all).toEqual([1, 1, expect.any(String)])

  f.worksheet.getRange('E2').setValue('beside')
  await clear('E1:H9')
  expect(there()).toEqual([0, 0, undefined])
  expect(cells('E1:H9').every((value) => value === null)).toBe(true)
  const { parts } = await f.saved()
  expect(Object.keys(parts).filter((name) => /pivot|slicer/i.test(name))).toEqual([])
  expect(parts['xl/charts/chart1.xml']).not.toContain('pivot')

  await f.command('univer.command.undo')
  expect(there()).toEqual(all)
  expect(cells('F1:G4')).toEqual(before)
  expect(cells('E2')).toEqual(['beside'])
  await f.command('univer.command.redo')
  expect(there()).toEqual([0, 0, undefined])
  expect(cells('E1:H9').every((value) => value === null)).toBe(true)
})

it('one of the file is out of the saved file, and its rows can then go in the same save', async () => {
  await reopen()
  f.select('F2')
  // what a refresh left for the save is not written into a PivotTable that is gone
  expect(handleRefreshPivot(pivotContext())).toBeNull()
  await settle()
  await clear('F1:G4')
  expect(sheetPivots(f.state, 'data')).toEqual([])
  expect(await left()).toEqual([])
  await f.command('univer.command.undo')
  expect(sheetPivots(f.state, 'data')).toHaveLength(1)
  expect(await left()).toContain(PIVOT)
  await f.command('univer.command.redo')
  await f.runOps([{ op: 'delete_rows', sheetId: 'data', row: 2, count: 1 }])
  await settle()
  expect(cells('A2')).toEqual(['West'])
  expect(await left()).toEqual([])
})

it('the assistant deletes by cell or name, and is told when there is none', async () => {
  const run = async (at: object) => {
    const op = { op: 'delete_pivot', sheetId: 'data', ...at } as never
    const context = { ...f.executorContext(), pivotContext }
    return applyChangePlan(planFromOps([op], f.workbook, 'Delete'), context, { userFacing: true })
  }
  const [{ name }] = sheetPivots(f.state, 'data') as [{ name: string }]
  expect((await run({ cell: 'A1' })).ok).toBe(false)
  expect((await run({ name: 'Other' })).ok).toBe(false)
  expect((await run({ cell: 'G3' })).ok).toBe(true)
  expect(cells('F1:G4').every((value) => value === null)).toBe(true)
  await settle()
  await f.command('univer.command.undo')
  expect(cells('G4')).toEqual([5])
  expect((await run({ name: name.toUpperCase() })).ok).toBe(true)
  expect(await left()).toEqual([])
})
