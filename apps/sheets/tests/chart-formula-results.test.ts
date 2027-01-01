// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Charts over formula cells follow a calculation (docs/spec/editors/spreadsheet.md, Charts
// over formulas); the engine calculates as in the App.
import { ICommandService, LifecycleService, LifecycleStages } from '@univerjs/core'
import { SetFormulaCalculationResultMutation } from '@univerjs/engine-formula'
import { afterEach, expect, it, vi } from 'vitest'
import { toSaveChartEdits } from '../src/renderer/edit-journal'
import { installCachedValueFallbackInterceptor } from '../src/renderer/formula-cached-fallback'
import { readChartGrid, readChartRangeVector } from '../src/renderer/univer-sync'
import { settleForSave } from '../src/renderer/visual-edit-sync'
import { ribbonOpsFixture } from './ribbon-ops-harness'

const opened: { dispose(): void }[] = []
afterEach(() => opened.splice(0).forEach((one) => one.dispose()))

const CHART = 'xl/charts/chart1.xml'
const chart = (path: string, ref: string, values: number[]) => ({
  id: path,
  sheetId: 'data',
  kind: 'chart',
  chartPath: path,
  anchor: { fromRow: 9, fromColumn: 1, toRow: 20, toColumn: 6 },
  chart: { chartTypes: ['bar'], series: [{ name: 'S', values, valuesRef: ref, categories: [] }] },
})

/** A1 is 2 and B1:B3 are A1 times 1, 2 and 3; the charts of `visuals` over them. */
async function open(...visuals: ReturnType<typeof chart>[]) {
  const f = ribbonOpsFixture()
  opened.push(f)
  f.runtime.univer.__getInjector().get(LifecycleService).stage = LifecycleStages.Steady
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  const calculated = vi.fn()
  commands.onCommandExecuted(({ id }) => {
    if (id === SetFormulaCalculationResultMutation.id) calculated()
  })
  const results = () => f.sheet().getRange('B1:B3').getRawValues().flat()
  f.sheet()
    .getRange('B1:B3')
    .setValues([['=A1*1'], ['=A1*2'], ['=A1*3']])
  await vi.waitFor(() => expect(results()).toEqual([2, 4, 6]), 10_000)
  // past the reading that the typing itself asks for
  await vi.waitFor(() => expect(f.visuals.chartSyncRef.current.timer).toBeNull(), 10_000)
  f.state.editJournal.cells.clear()
  ;(f.state.file.visuals as unknown[]).push(...visuals)
  const redrawn = vi.fn()
  f.visuals.refreshLazyVisuals = redrawn
  /** Waits for the results of `change` and for the charts to have read them. */
  const change = async (run: () => unknown) => {
    calculated.mockClear()
    run()
    await vi.waitFor(() => expect(calculated).toHaveBeenCalled(), 10_000)
    await vi.waitFor(() => expect(f.visuals.chartSyncRef.current.timer).toBeNull(), 10_000)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return { ...f, commands, change, redrawn, results }
}

it('a chart with cached values shows and saves the new results, redrawn once', async () => {
  const f = await open(chart(CHART, 'Data!$B$1:$B$3', [2, 4, 6]))
  await f.change(() => f.sheet().getRange('A1').setValue(10))
  expect(f.results()).toEqual([10, 20, 30])
  expect(toSaveChartEdits(f.state.editJournal)).toMatchObject([
    { chartPath: CHART, series: [{ index: 0, values: [10, 20, 30] }] },
  ])
  expect(f.redrawn).toHaveBeenCalledTimes(1)
})

it('a save right after an edit has the new results in its charts', async () => {
  const f = await open(chart(CHART, 'Data!$B$1:$B$3', [2, 4, 6]))
  f.sheet().getRange('A1').setValue(10)
  await settleForSave(f.visuals)
  expect(toSaveChartEdits(f.state.editJournal)).toMatchObject([
    { chartPath: CHART, series: [{ index: 0, values: [10, 20, 30] }] },
  ])
  expect(f.visuals.chartSyncRef.current.timer).toBeNull()
})

it('a chart over a deleted or inserted row has a point less or more, also one edited before', async () => {
  const stored = chart(CHART, 'Data!$D$1:$D$4', [1, 2, 3, 4])
  Object.assign(stored.chart.series[0]!, {
    categories: ['a', 'b', 'c', 'd'],
    categoriesRef: 'Data!$C$1:$C$4',
  })
  const f = await open()
  const synced = async (run: () => unknown) => {
    await run()
    await vi.waitFor(() => expect(f.visuals.chartSyncRef.current.timer).toBeNull(), 10_000)
    await new Promise((resolve) => setTimeout(resolve, 50))
    return toSaveChartEdits(f.state.editJournal)?.[0]?.series?.[0]
  }
  await synced(() =>
    f
      .sheet()
      .getRange('C1:D4')
      .setValues([
        ['a', 1],
        ['b', 2],
        ['c', 3],
        ['d', 4],
      ]),
  )
  ;(f.state.file.visuals as unknown[]).push(stored)
  await synced(() => f.sheet().getRange('D1').setValue(9))
  expect(await synced(() => f.sheet().deleteRow(3))).toMatchObject({
    values: [9, 2, 3],
    categories: ['a', 'b', 'c'],
    valuesRef: 'Data!$D$1:$D$3',
  })
  expect(await synced(() => f.sheet().insertRowBefore(1))).toMatchObject({
    values: [9, 0, 2, 3],
    blanks: [1],
    categories: ['a', '', 'b', 'c'],
    valuesRef: 'Data!$D$1:$D$4',
  })
})

it('a formula error stays the gap the file has, in another calculation and its Undo', async () => {
  const stored = chart(CHART, 'Data!$B$1:$B$3', [2, 0, 6])
  Object.assign(stored.chart.series[0]!, { blanks: [1] })
  const f = await open(stored)
  await f.change(() => f.sheet().getRange('B2').setValue('=IF(A1>0,NA(),1)'))
  expect(f.state.editJournal.chartEdits.size).toBe(0)
  const saved = (values: number[]) => [{ series: [{ index: 0, values, blanks: [1] }] }]
  await f.change(() => f.sheet().getRange('A1').setValue(10))
  expect(toSaveChartEdits(f.state.editJournal)).toMatchObject(saved([10, 0, 30]))
  await f.change(() => f.runtime.univerAPI.undo())
  expect(toSaveChartEdits(f.state.editJournal)).toMatchObject(saved([2, 0, 6]))
})

it('a chart without cached values is redrawn once, and nothing is written into it', async () => {
  const f = await open(chart(CHART, 'Data!$B$1:$B$3', []))
  await f.change(() => f.sheet().getRange('A1').setValue(10))
  expect(f.redrawn).toHaveBeenCalledTimes(1)
  expect(f.state.editJournal.chartEdits.size).toBe(0)
})

it('a chart whose bubble sizes or error amounts alone change is redrawn once', async () => {
  const ref = 'Data!$B$1:$B$3'
  const bar = { axis: 'y', side: 'both', kind: 'cust', plusRef: ref, endCap: true }
  for (const live of [
    { bubbles: { sizes: [1], sizesRef: ref, scale: 100, byWidth: false } },
    { errorBars: [bar] },
  ]) {
    const stored = chart(CHART, 'Data!$D$1:$D$3', [1, 2, 3])
    Object.assign(stored.chart.series[0]!, live)
    const f = await open(stored)
    await f.change(() => f.sheet().getRange('A1').setValue(10))
    expect(f.redrawn).toHaveBeenCalledTimes(1)
    expect(f.state.editJournal.chartEdits.size).toBe(0)
  }
})

it('a chart over other cells is left alone', async () => {
  const f = await open(chart(CHART, 'Data!$D$1:$D$3', []))
  await f.change(() => f.sheet().getRange('A1').setValue(10))
  expect(f.redrawn).not.toHaveBeenCalled()
})

it('a calculation without an edit, as after opening, changes no chart of the file', async () => {
  const f = await open(chart(CHART, 'Data!$B$1:$B$3', [2, 4, 7]))
  await f.change(() =>
    f.commands.executeCommand(SetFormulaCalculationResultMutation.id, {
      unitData: { 'file-ribbon-ops': { data: { 2: { 1: { v: 6 } } } } },
      unitOtherData: {},
    }),
  )
  expect(f.state.editJournal.chartEdits.size).toBe(0)
})

it('a chart without cached values reads its cells once they are loaded', async () => {
  const f = await open(chart(CHART, 'Data!$D$1:$D$3', []))
  f.state.flags.preloadRunning = true
  const read = readChartRangeVector(f.state, f.runtime, CHART, 'Data!$D$1:$D$3')
  f.sheet()
    .getRange('D1:D3')
    .setValues([[1], [2], [3]])
  f.state.flags.preloadRunning = false
  expect((await read).vector).toEqual([1, 2, 3])
})

it("a chart reads the file's cached value for a formula the engine cannot compute, until the cell is edited", async () => {
  const stored = chart(CHART, 'Data!$B$1:$B$3', [2, 42, 6])
  Object.assign(stored.chart.series[0]!, {
    categories: ['Q1', 'Q2', 'Q3'],
    categoriesRef: 'Data!$C$1:$C$3',
  })
  const f = await open(stored)
  opened.push(installCachedValueFallbackInterceptor(f.runtime, f.refs.lazyWorkbookRef))
  await f.change(() => {
    f.sheet()
      .getRange('C1:C3')
      .setValues([['Q1'], ['=CELL("filename",A1)'], ['Q3']])
    f.sheet().getRange('B2').setValue('=INDIRECT("[other.xlsx]Sheet1!A1")')
  })
  // Treat the sheet as freshly opened from a file whose cached results were 42 and Q2.
  f.state.editJournal.cells.clear()
  f.state.editJournal.chartEdits.clear()
  f.state.cachedFormulaValues.set(
    'data',
    new Map<string, string | number | boolean>([
      ['1:1', 42],
      ['1:2', 'Q2'],
    ]),
  )
  expect(f.sheet().getRange('B2:C2').getValues()).toEqual([[42, 'Q2']])
  expect((await readChartRangeVector(f.state, f.runtime, CHART, 'Data!$B$1:$B$3')).vector).toEqual([
    2, 42, 6,
  ])
  expect((await readChartRangeVector(f.state, f.runtime, CHART, 'Data!$C$1:$C$3')).vector).toEqual([
    'Q1',
    'Q2',
    'Q3',
  ])
  const scans = vi.spyOn(f.state.editJournal.cells, 'values')
  expect((await readChartGrid(f.state, f.runtime, 'data', 'B1:C3')).values).toEqual([
    [2, 'Q1'],
    [42, 'Q2'],
    [6, 'Q3'],
  ])
  expect(scans).toHaveBeenCalledTimes(1)
  await f.change(() =>
    f
      .sheet()
      .getRange('B2:C2')
      .setValues([['=CELL("filename",A1)', '=CELL("filename",B1)']]),
  )
  expect(f.sheet().getRange('B2:C2').getValues()).toEqual([['#VALUE!', '#VALUE!']])
  expect((await readChartRangeVector(f.state, f.runtime, CHART, 'Data!$B$1:$B$3')).vector).toEqual([
    2,
    '#VALUE!',
    6,
  ])
  expect(toSaveChartEdits(f.state.editJournal)).toMatchObject([
    {
      chartPath: CHART,
      series: [{ index: 0, values: [2, 0, 6], blanks: [1], categories: ['Q1', '#VALUE!', 'Q3'] }],
    },
  ])
})
