// SPDX-License-Identifier: Apache-2.0
// The PivotCharts of a PivotTable that was built again: they plot what it shows now, as Insert
// PivotChart would (docs/spec/editors/spreadsheet.md, PivotCharts).
import { seriesReplaceable } from '@gladoffice/sheets-core/chart-series'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  applyChartStateEdit,
  type ChartGridValue,
  type ChartSeriesVisualState,
  type ChartStateEdit,
  type ChartVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  buildPivotChartData,
  type PivotChartData,
} from '@gladoffice/xlsx-gateway/domain/pivot-chart'
import type { WorkbookVisualObject } from '../shared/desktop-api'
import { recordChartEdit } from './edit-journal-visuals'
import type { PivotActionContext } from './pivot-actions'
import { pivotCaption, sheetPivots, shownDefinition } from './sheet-pivots'
import type { LazyWorkbookState } from './univer-state'
import { pushVisualUndo } from './univer-sync'

type Plotted = Pick<
  ChartSeriesVisualState,
  'name' | 'values' | 'categories' | 'valuesRef' | 'categoriesRef'
>

/** What a chart shows of the PivotTable. Series with cells follow their values by themselves. */
const plotted = (series: readonly Plotted[]) =>
  JSON.stringify(
    series.map(({ name, values, categories, valuesRef, categoriesRef }) =>
      valuesRef && categoriesRef
        ? [name, ...[valuesRef, categoriesRef].map((ref) => ref.replaceAll("'", ''))]
        : [name, values, categories],
    ),
  )

/** Series that stay as many keep their look; otherwise one keeps the colour it had by its name. */
export function replotted(
  chart: ChartVisualState,
  { series }: PivotChartData,
): Pick<ChartStateEdit, 'series' | 'seriesSet' | 'title'> | null {
  const [only] = chart.series.length === 1 && series.length === 1 ? chart.series : []
  const now = series.map((one) => ({
    ...one,
    // Excel's one series has the name of a cell, "Total" in its language; ours has a text
    name: only?.nameRef ? only.name : one.name,
    values: [...one.values],
    categories: [...one.categories],
  }))
  if (plotted(chart.series) === plotted(now)) return null
  if (now.length === chart.series.length && now.every((one) => one.valuesRef && one.categoriesRef))
    return {
      // the chart of one value is called after it
      ...(only && chart.title === only.name ? { title: now[0]!.name } : {}),
      series: now.map(({ name, ...one }, index) => ({
        ...one,
        index,
        ...(name === chart.series[index]!.name ? {} : { name }),
      })),
    }
  if (!seriesReplaceable(chart)) return null
  const colors = new Map(chart.series.map(({ name, color }) => [name, color]))
  return { seriesSet: now.map((one) => ({ ...one, color: colors.get(one.name) })) }
}

/** What a chart of the file says it plots, in lower case: the sheet has its name from the opening. */
export const filePivotSource = ({ file }: LazyWorkbookState, sheetId: string, pivot = '') =>
  `${file.sheets.find(({ id }) => id === sheetId)?.name}!${pivot}`.toLowerCase()

/** Changes charts, and puts them back (`was`) with Undo. */
export function chartStep(ctx: PivotActionContext, put: (was: boolean) => void): void {
  const show = (was: boolean) => () => {
    put(was)
    ctx.refreshLazyVisuals(ctx.lazyWorkbookRef.current!)
  }
  show(false)()
  pushVisualUndo(ctx.univerRef.current!, { undo: show(true), redo: show(false) })
}

export function replotPivotCharts(ctx: PivotActionContext, sheetId: string, path: string): void {
  const [runtime, state] = [ctx.univerRef.current!, ctx.lazyWorkbookRef.current!]
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!
  const { visualAdds, visualEdits, chartEdits } = state.editJournal
  const pivot = sheetPivots(state, sheetId).find((one) => one.path === path)
  const definition = shownDefinition(state, path)
  if (!pivot?.name || !definition) return
  const data = buildPivotChartData(
    definition,
    sheet.getSheetName(),
    parseRange(pivot.outputRef),
    sheet.getRange(pivot.outputRef).getValues() as ChartGridValue[][],
    pivotCaption(state),
  )
  if (data.series.length === 0) return
  const step = (put: (was: boolean) => void) => chartStep(ctx, put)
  for (const before of [...visualAdds]) {
    const { chart, id } = before
    if (before.sheetId !== sheetId || !chart || chart.pivotTable !== pivot.name) continue
    const edit = replotted(chart, data)
    if (!edit) continue
    const { pivotTable } = chart
    const after = {
      ...before,
      chart: { ...applyChartStateEdit(chart, edit), pivotTable },
    } as WorkbookVisualObject
    step((was) => {
      const at = visualAdds.findIndex((one) => one.id === id)
      if (at >= 0) visualAdds[at] = was ? before : after
    })
  }
  const source = filePivotSource(state, sheetId, pivot.name)
  for (const { id, chart, chartPath } of state.file.visuals) {
    if (!chartPath || !chart || visualEdits.get(id)?.remove) continue
    if (chart.pivotSource?.toLowerCase() !== source) continue
    const before = chartEdits.get(chartPath)
    const edit = replotted(applyChartStateEdit(chart, before), data)
    if (!edit) continue
    if (edit.seriesSet && before) {
      // these name the old series by number
      const { seriesAxis: _axis, trendlines: _trendlines, errorBars: _bars, ...rest } = before
      chartEdits.set(chartPath, rest)
    }
    recordChartEdit(state.editJournal, chartPath, edit)
    const after = chartEdits.get(chartPath)
    step((was) => {
      const edits = was ? before : after
      if (edits) chartEdits.set(chartPath, edits)
      else chartEdits.delete(chartPath)
    })
  }
}
