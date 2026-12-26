// SPDX-License-Identifier: Apache-2.0
/// A chart's series renamed, repointed, added or removed (docs/spec/sheets-agent.md, Chart
/// series): the editor's Select Data dialog, its assistant's editChart.seriesData and the
/// CLI build their chart edit here, from the chart's series and a range reader.
import { cutText } from '@gladoffice/platform/cut-text'
import {
  columnLabel,
  parseRange,
  rangeCellCount,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  chartSupportsSeriesReplace,
  transposeChartSeries,
  type ChartGridValue,
  type ChartSeriesVisualState,
  type ChartVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { EditChartOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { blanksOf, canTranspose, seriesPlot } from '@gladoffice/xlsx-gateway/glad/chart-values'
import type { WorkbookChartEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'

/// The cells of a range, in order, and its absolute reference (`'Sheet 1'!$B$2:$B$5`).
export interface ChartVector {
  readonly vector: readonly ChartGridValue[]
  readonly ref: string
}

/// Reads a range typed by the user or an op; `sheetId` defaults to the chart's sheet.
export type ChartRangeReader = (range: string, sheetId?: string) => Promise<ChartVector>

/// One series of the new set: a kept one (`source`, its index in the chart) or an added one.
export interface ChartSeriesRow {
  readonly source: number | null
  readonly name?: string | undefined
  readonly valuesRange?: string | undefined
  readonly categoriesRange?: string | undefined
  readonly sheetId?: string | undefined
}

/// The series changes of editChart, as the op schema has them.
type SeriesChange = Pick<EditChartOperation, 'seriesData' | 'switchRowColumn'>

type SeriesSet = NonNullable<WorkbookChartEdit['seriesSet']>
type SeriesEdits = NonNullable<WorkbookChartEdit['series']>

/// `needs-values`: an added series (named `series`) without a values range; `keep-one`: no
/// series left.
export class ChartSeriesError extends Error {
  constructor(
    readonly code: 'needs-values' | 'keep-one',
    message: string,
    readonly series = '',
  ) {
    super(message)
  }
}

/// Absolute A1 reference of a range on a sheet, the sheet name quoted.
export function absRangeRef(sheetName: string, range: string): string {
  const bounds = parseRange(range)
  const name = sheetName.replace(/'/g, "''")
  return (
    `'${name}'!$${columnLabel(bounds.startColumn)}$${bounds.startRow + 1}` +
    `:$${columnLabel(bounds.endColumn)}$${bounds.endRow + 1}`
  )
}

const numbers = (vector: readonly ChartGridValue[]) =>
  vector.map((value) => {
    const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim())
    return Number.isFinite(numeric) ? numeric : 0
  })
const labels = (vector: readonly ChartGridValue[]) =>
  vector.map((value) => cutText(String(value ?? ''), 255))

/// A full replacement drops details such as error bars and individual point labels.
export const seriesReplaceable = (chart: ChartVisualState): boolean =>
  !chart.seriesFixed && chartSupportsSeriesReplace(chart.chartTypes)

/// The full new series set (Select Data): every kept series carries its data, refs and colour.
export async function buildSeriesSet(
  current: readonly ChartSeriesVisualState[],
  rows: readonly ChartSeriesRow[],
  read: ChartRangeReader,
  seriesName: (n: number) => string,
): Promise<SeriesSet> {
  const entries: SeriesSet[number][] = []
  for (const [at, row] of rows.entries()) {
    const original = row.source === null ? undefined : current[row.source]
    const name = row.name?.trim() || original?.name || seriesName(at + 1)
    const valuesRange = row.valuesRange?.trim()
    const categoriesRange = row.categoriesRange?.trim()
    if (!original && !valuesRange)
      throw new ChartSeriesError('needs-values', `The series "${name}" needs a values range.`, name)
    let values = original?.values ?? []
    let blanks: { blanks?: number[] | undefined } = original?.blanks
      ? { blanks: original.blanks }
      : {}
    let valuesRef = original?.valuesRef
    if (valuesRange) {
      const got = await read(valuesRange, row.sheetId)
      values = numbers(got.vector)
      blanks = blanksOf(got.vector)
      valuesRef = got.ref
    }
    let categories = original?.categories
    let categoriesRef = original?.categoriesRef
    if (categoriesRange) {
      const got = await read(categoriesRange, row.sheetId)
      categories = labels(got.vector)
      categoriesRef = got.ref
    }
    entries.push({
      ...seriesPlot(original ?? entries.at(-1) ?? current[0]!),
      name: cutText(name, 255),
      values,
      ...blanks,
      ...(categories === undefined ? {} : { categories }),
      ...(valuesRef === undefined ? {} : { valuesRef }),
      ...(categoriesRef === undefined ? {} : { categoriesRef }),
      ...(original?.color === undefined ? {} : { color: original.color }),
    })
  }
  if (entries.length === 0) throw new ChartSeriesError('keep-one', 'A chart keeps one series.')
  return entries
}

const reshapes = (count: number, entries: NonNullable<SeriesChange['seriesData']>) =>
  entries.some((entry) => entry.remove || entry.index >= count)

/// Why editChart.seriesData cannot apply to a chart with these series and plot types, if it cannot.
export function seriesDataProblem(
  chart: ChartVisualState,
  { seriesData: entries = [], switchRowColumn }: SeriesChange,
): string | undefined {
  const count = chart.series.length
  for (const entry of entries) {
    if (entry.index >= count && (entry.remove || entry.valuesRange === undefined))
      return `the chart has ${count} series (0-${count - 1}); series #${entry.index} would be a new one, which needs valuesRange`
    // one row or one column of at most 1,000 cells, as the editor reads a series range
    for (const range of [entry.valuesRange, entry.categoriesRange]) {
      if (range === undefined) continue
      const bounds = parseRange(range)
      if (bounds.startRow !== bounds.endRow && bounds.startColumn !== bounds.endColumn)
        return `${range} must be a single row or a single column of cells.`
      if (rangeCellCount(bounds) > 1000) return `${range} covers more than 1000 cells.`
    }
  }
  if (!switchRowColumn && !reshapes(count, entries)) return undefined
  if (!seriesReplaceable(chart))
    return 'adding or removing a series needs a chart with one plot (not a combo chart)'
  if (switchRowColumn)
    return canTranspose(chart.series[0]?.categories.length)
      ? undefined
      : 'Switch Row/Column needs 1 to 24 categories.'
  const removed = new Set(entries.filter((e) => e.remove).map((e) => e.index))
  if (removed.size >= count && !entries.some((e) => e.index >= count))
    return 'a chart keeps at least one series'
  return undefined
}

/// editChart.seriesData as a chart edit: renames and repoints are per-series edits; an added
/// or removed series makes the whole set (`seriesSet`), as Select Data writes it.
export async function seriesDataEdit(
  current: readonly ChartSeriesVisualState[],
  { seriesData: entries = [], switchRowColumn }: SeriesChange,
  read: ChartRangeReader,
  seriesName: (n: number) => string,
): Promise<{ series: SeriesEdits } | { seriesSet: SeriesSet }> {
  if (switchRowColumn) return { seriesSet: transposeChartSeries(current, seriesName)! }
  if (reshapes(current.length, entries)) {
    const removed = new Set(entries.filter((e) => e.remove).map((e) => e.index))
    const edits = new Map(entries.map((e) => [e.index, e]))
    const kept = current.flatMap((_, index) =>
      removed.has(index) ? [] : [{ ...edits.get(index), source: index }],
    )
    const added = entries
      .filter((e) => e.index >= current.length && !e.remove)
      .sort((a, b) => a.index - b.index)
      .map((e) => ({ ...e, source: null }))
    return { seriesSet: await buildSeriesSet(current, [...kept, ...added], read, seriesName) }
  }
  const series: SeriesEdits[number][] = []
  for (const entry of entries) {
    const values = entry.valuesRange && (await read(entry.valuesRange, entry.sheetId))
    const categories = entry.categoriesRange && (await read(entry.categoriesRange, entry.sheetId))
    series.push({
      index: entry.index,
      ...(entry.name === undefined ? {} : { name: entry.name }),
      ...(values
        ? { values: numbers(values.vector), ...blanksOf(values.vector), valuesRef: values.ref }
        : {}),
      ...(categories
        ? { categories: labels(categories.vector), categoriesRef: categories.ref }
        : {}),
    })
  }
  return { series }
}
