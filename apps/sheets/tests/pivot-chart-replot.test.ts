// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, PivotCharts: a PivotTable that is built again builds its charts.
import { readChartAxes } from '@gladoffice/sheets-core/chart-axes'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordChartEdit } from '../src/renderer/edit-journal-visuals'
import type { SlicerUiState } from '../src/renderer/panel-models'
import {
  handleCreateSlicer,
  handleRefreshPivot,
  handleSlicerToggle,
  pivotEditInitial,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { handleEditPivotApply } from '../src/renderer/pivot-dialog-actions'
import { sheetPivots } from '../src/renderer/sheet-pivots'
import { handleInsertChart, type VisualActionContext } from '../src/renderer/visual-actions'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const CHART = 'xl/charts/chart1.xml'
let f: Awaited<ReturnType<typeof editWorkbook>>
let slicers: readonly SlicerUiState[]
const refreshLazyVisuals = vi.fn()
const pivotContext = () =>
  ({
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    slicers,
    setSlicers: (update) => void (slicers = update(slicers)),
    timelines: [],
    setTimelines: () => {},
    openFieldPicker: () => {},
    setMessage: () => {},
    setPendingEdits: () => {},
    refreshLazyVisuals,
  }) satisfies PivotActionContext
const insertChart = async () => {
  f.select('G2')
  const context = { ...f.ribbon.visualContext(), pivotContext } as unknown as VisualActionContext
  await handleInsertChart(context, 'column')
}
const refresh = async () => {
  f.select('G2')
  expect(handleRefreshPivot(pivotContext())).toBeNull()
  await settle()
}
const undo = async () => {
  await f.runtime.univerAPI.undo()
  await settle()
}
const pivot = (columnField?: string) => ({
  op: 'add_pivot' as const,
  sheetId: 'data',
  sourceRange: 'A1:C5',
  targetCell: 'F1',
  rowFields: ['Region'],
  ...(columnField ? { columnField } : {}),
  values: [{ field: 'Sales', agg: 'sum' as const }],
})
const added = () => {
  const { series, pivotTable } = f.state.editJournal.visualAdds[0]!.chart!
  expect(pivotTable).toBe('Pivot1')
  return series.map(({ name, valuesRef, values, categories }) => [
    name,
    valuesRef?.replaceAll(/['$]/g, ''),
    values,
    categories,
  ])
}

beforeEach(async () => {
  slicers = []
  refreshLazyVisuals.mockClear()
  f = await editWorkbook(client, madeWorkbook())
  f.worksheet.getRange('A1:C5').setValues([
    ['Region', 'Rep', 'Sales'],
    ['East', 'Ann', 1],
    ['East', 'Bob', 2],
    ['West', 'Ann', 4],
    ['West', 'Cy', 8],
  ])
})
afterEach(() => f.dispose())

it('a new category of a refresh is in the chart, and Undo takes it out', async () => {
  await f.runOps([pivot()])
  await settle()
  await insertChart()
  const first = [['Sum of Sales', 'Data!G2:G3', [3, 12], ['East', 'West']]]
  expect(added()).toEqual(first)
  f.worksheet.getRange('A5').setValue('North')
  await refresh()
  expect(added()).toEqual([['Sum of Sales', 'Data!G2:G4', [3, 4, 8], ['East', 'West', 'North']]])
  expect(refreshLazyVisuals).toHaveBeenCalled()
  await undo()
  expect(added()).toEqual(first)
  await f.runtime.univerAPI.redo()
  await settle()
  const { parts } = await f.saved()
  expect(parts[CHART]).toContain('$G$2:$G$4</c:f>')
  expect(parts[CHART]).toContain('<c:pivotSource>')
})

it('a slicer leaves the grand total out, and a series that goes leaves the others their colour', async () => {
  await f.runOps([pivot('Rep')])
  await settle()
  await insertChart()
  const { visualAdds } = f.state.editJournal
  visualAdds[0]!.chart!.series[1]!.color = '#112233'
  expect(added().map(([name]) => name)).toEqual(['Ann', 'Bob', 'Cy'])
  const { path } = sheetPivots(f.state, 'data')[0]!
  const picker = { sheetId: 'data', pivotPath: path, fields: [] }
  expect(handleCreateSlicer(pivotContext(), picker, 0)).toBeNull()
  const [{ id, members }] = slicers as [SlicerUiState]
  handleSlicerToggle(pivotContext(), id, members.find(({ label }) => label === 'West')!.member)
  await settle()
  const series = visualAdds[0]!.chart!.series
  for (const { valuesRef } of series) expect(valuesRef).toMatch(/\$3:\$\w\$3$/)
  expect(series.find(({ name }) => name === 'Bob')?.color).toBe('#112233')
})

it('Edit PivotTable gives the chart the new rows', async () => {
  await f.runOps([pivot()])
  await settle()
  await insertChart()
  const ctx = pivotContext()
  const { sourceRange } = pivotEditInitial(ctx)!
  const config = {
    sourceRange,
    rowFieldIndices: [1],
    colFieldIndices: [],
    groupings: [],
    labelFilters: [],
    valueFilters: [],
    values: [{ fieldIndex: 2, agg: 'sum' }],
    targetCell: 'F1',
  }
  expect(handleEditPivotApply(ctx, config as never)).toBeNull()
  expect(added()).toEqual([['Sum of Sales', 'Data!G2:G4', [5, 2, 8], ['Ann', 'Bob', 'Cy']]])
})

it('another value of as many cells names the series and the chart anew', async () => {
  await f.runOps([pivot()])
  await settle()
  await insertChart()
  f.select('G2')
  const ctx = pivotContext()
  const config = {
    sourceRange: pivotEditInitial(ctx)!.sourceRange,
    rowFieldIndices: [0],
    colFieldIndices: [],
    groupings: [],
    labelFilters: [],
    valueFilters: [],
    values: [{ fieldIndex: 2, agg: 'count' }],
    targetCell: 'F1',
  }
  expect(handleEditPivotApply(ctx, config as never)).toBeNull()
  expect(added()[0]![0]).toBe('Count of Sales')
  expect(f.state.editJournal.visualAdds[0]!.chart!.title).toBe('Count of Sales')
})

it('a new set of series drops the settings of the old ones by number', () => {
  const { editJournal } = f.state
  recordChartEdit(editJournal, CHART, { seriesAxis: { 1: 'secondary' }, title: 'Kept' })
  const seriesSet = [{ name: 'One', values: [1] }]
  recordChartEdit(editJournal, CHART, { seriesSet })
  expect(editJournal.chartEdits.get(CHART)).toEqual({ title: 'Kept', seriesSet })
})

it('a PivotChart of the file is built again too, one with other cells is not', async () => {
  await f.runOps([pivot()])
  await settle()
  await insertChart()
  await f.runOps([{ op: 'add_chart', sheetId: 'data', chartType: 'column', dataRange: 'A1:C5' }])
  await settle()
  const { bytes, parts } = await f.saved()
  f.dispose()
  f = await editWorkbook(client, bytes)
  const file = await client.open<WorkbookFile>(bytes)
  await readChartAxes(file.visuals, (paths) => client.readEntries(bytes, paths))
  f.state.file.visuals.push(...file.visuals.map((one) => ({ ...one, sheetId: 'data' })))
  await client.close(file.sessionId)
  const table = f.state.file.sheets.flatMap(({ pivotTables }) => pivotTables)[0]!
  const definition = parsePivotDefinition(parts[table.path]!, parts[table.cachePath!]!)
  f.state.pivotDefinitions.set(table.path, definition)
  table.name = definition.name
  f.worksheet.getRange('A5').setValue('North')
  await refresh()
  const saved = await f.saved()
  expect(saved.parts[CHART]).toContain('$G$2:$G$4</c:f>')
  expect(saved.parts[CHART]).toContain('<c:name>[]Data!Pivot1</c:name>')
  expect(saved.parts['xl/charts/chart2.xml']).toContain("'Data'!$C$2:$C$5</c:f>")
  await undo()
  expect(f.state.editJournal.chartEdits.has(CHART)).toBe(false)
})
