// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, PivotCharts: which charts the saved file binds to a PivotTable.
import {
  applyChartStateEdit,
  type ChartVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { renamePivotSource } from '@gladoffice/xlsx-gateway/glad/pivot-charts'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { handleRefreshPivot, type PivotActionContext } from '../src/renderer/pivot-actions'
import {
  handleInsertChart,
  handleInsertPivotChart,
  type VisualActionContext,
} from '../src/renderer/visual-actions'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

type Book = Awaited<ReturnType<typeof editWorkbook>>
const CHART = 'xl/charts/chart1.xml'
const BOUND = '<c:name>[]Data!Pivot1</c:name>'
let f: Book

const open = async (bytes: Uint8Array) => {
  f.dispose()
  f = await editWorkbook(client, bytes)
}
const pivotContext = () =>
  ({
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
  }) as unknown as PivotActionContext
const visualContext = () =>
  ({ ...f.ribbon.visualContext(), pivotContext }) as unknown as VisualActionContext
const pivot = (rowFields: string[], targetCell = 'F1') => ({
  op: 'add_pivot' as const,
  sheetId: 'data',
  sourceRange: 'A1:C5',
  targetCell,
  rowFields,
  values: [{ field: 'Sales', agg: 'sum' as const }],
})
const chart = (dataRange: string, chartType: 'column' | 'scatter' = 'column') => ({
  op: 'add_chart' as const,
  sheetId: 'data',
  chartType,
  dataRange,
})

beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
  f.worksheet.getRange('A1:C5').setValues([
    ['Region', 'Rep', 'Sales'],
    ['East', 'Ann', 1],
    ['East', 'Bob', 2],
    ['West', 'Ann', 4],
    ['West', 'Cy', 8],
  ])
  await f.runOps([pivot(['Region'])])
  await settle()
})
afterEach(() => {
  f.dispose()
  vi.unstubAllGlobals()
})

it('a chart inserted from a cell of a new PivotTable is saved as its PivotChart', async () => {
  f.select('G2')
  await handleInsertChart(visualContext(), 'area')
  const { parts } = await f.saved()
  const xml = parts[CHART]!
  expect(xml).toContain(`<c:pivotSource>${BOUND}<c:fmtId val="0"/></c:pivotSource><c:chart>`)
  // Excel's order in CT_Chart
  expect(xml).toMatch(
    /<\/c:title><c:autoTitleDeleted val="0"\/><c:pivotFmts>.*<\/c:pivotFmts><c:plotArea>/,
  )
  expect(xml).toContain('<c:areaChart>')
  // without the grand total
  expect(xml).toContain('$G$2:$G$3</c:f>')
})

it('a chart from a PivotTable of the file is bound too, and an unrelated edit keeps the binding', async () => {
  await open((await f.saved()).bytes)
  f.state.pivotDefinitions.clear()
  await f.runOps([chart('F1:G4')])
  await settle()
  const first = await f.saved()
  expect(first.parts[CHART]).toContain(BOUND)
  await open(first.bytes)
  f.worksheet.getRange('J9').setValue('note')
  const second = await f.saved()
  expect(second.parts[CHART]).toBe(first.parts[CHART])
})

it('a PivotChart over subtotals, which has no cell references, is bound by name', async () => {
  await f.runOps([pivot(['Region', 'Rep'], 'J1')])
  await settle()
  f.select('J2')
  await handleInsertPivotChart(visualContext(), 'column')
  const { parts } = await f.saved()
  expect(parts[CHART]).toContain('<c:name>[]Data!Pivot2</c:name>')
  expect(parts[CHART]).not.toContain('<c:f>')
})

it('part of a PivotTable, and a scatter chart, stay ordinary charts', async () => {
  await f.runOps([chart('F1:G2'), chart('G1:G4', 'scatter')])
  await settle()
  const { parts } = await f.saved()
  expect(parts[CHART]).toContain('<c:barChart>')
  expect(parts['xl/charts/chart2.xml']).toContain('<c:scatterChart>')
  expect(parts[CHART]! + parts['xl/charts/chart2.xml']!).not.toContain('pivot')
})

it('a PivotTable moved or refreshed after the chart was made is still its source', async () => {
  f.select('G2')
  await handleInsertChart(visualContext(), 'column')
  await f.runOps([{ op: 'insert_cols', sheetId: 'data', column: 'E', count: 1 }])
  await settle()
  f.worksheet.getRange('A5').setValue('North')
  f.select('H2')
  expect(handleRefreshPivot(pivotContext())).toBeNull()
  await settle()
  const { parts } = await f.saved()
  expect(parts['xl/pivotTables/pivotTable1.xml']).toContain('ref="G1:H5"')
  expect(parts[CHART]).toContain(BOUND)
})

it('a chart whose PivotTable is not in the saved file is an ordinary chart', async () => {
  f.select('G2')
  await handleInsertChart(visualContext(), 'column')
  f.state.editJournal.pivotAdds.length = 0
  const { parts } = await f.saved()
  expect(parts[CHART]).toContain('<c:barChart>')
  expect(parts[CHART]).not.toContain('pivot')
})

it('a series pointed at other cells is no longer the PivotTable’s, new values of the same cells are', () => {
  const state = {
    chartTypes: ['barChart'],
    series: [{ name: 'Sum', categories: ['a'], values: [1], valuesRef: 'Data!$G$2:$G$2' }],
    pivotTable: 'Pivot1',
  } as unknown as ChartVisualState
  const refreshed = { index: 0, values: [2], valuesRef: 'Data!$G$2:$G$2' }
  expect(applyChartStateEdit(state, { series: [refreshed] }).pivotTable).toBe('Pivot1')
  const other = { ...refreshed, valuesRef: 'Data!$K$2:$K$2' }
  expect(applyChartStateEdit(state, { series: [other] }).pivotTable).toBeUndefined()
})

it('renaming a sheet leaves the PivotCharts of a sheet whose name begins with its name and a "!"', () => {
  const source = (name: string) =>
    `<c:pivotSource><c:name>[]${name}</c:name><c:fmtId val="0"/></c:pivotSource>`
  const renamed = (name: string) => renamePivotSource(source(name), 'Sales', 'Totals')
  expect(renamed('Sales!Pivot1')).toBe(source('Totals!Pivot1'))
  expect(renamed('Sales!2026!Pivot1')).toBe(source('Sales!2026!Pivot1'))
})
