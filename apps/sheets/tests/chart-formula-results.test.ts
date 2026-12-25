// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Charts over formula cells follow a calculation (docs/spec/editors/spreadsheet.md, Charts
// over formulas); the engine calculates as in the App.
import { ICommandService, LifecycleService, LifecycleStages } from '@univerjs/core'
import { SetFormulaCalculationResultMutation } from '@univerjs/engine-formula'
import { afterEach, expect, it, vi } from 'vitest'
import { toSaveChartEdits } from '../src/renderer/edit-journal'
import { readChartRangeVector } from '../src/renderer/univer-sync'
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
