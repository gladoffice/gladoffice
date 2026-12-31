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

async function rangeData(
  read: ChartRangeReader,
  row: Omit<ChartSeriesRow, 'source'>,
  original?: ChartSeriesVisualState,
) {
  const vector = (range?: string, ref?: string) =>
    range?.trim() ? read(range.trim(), row.sheetId) : ref && read(ref)
  const values = await vector(row.valuesRange, original?.valuesRef)
  const categories = await vector(row.categoriesRange, original?.categoriesRef)
  const nameRef = !row.name || row.name === original?.name ? original?.nameRef : undefined
  return {
    ...(nameRef && { nameRef, name: labels((await read(nameRef)).vector)[0]! }),
    ...(values && {
      values: numbers(values.vector),
      blanks: blanksOf(values.vector).blanks,
      valuesRef: values.ref,
    }),
    ...(categories && { categories: labels(categories.vector), categoriesRef: categories.ref }),
  }
}

/// A full replacement drops details such as error bars and individual point labels.
export const seriesReplaceable = (chart: ChartVisualState): boolean =>
  !chart.seriesFixed && chartSupportsSeriesReplace(chart.chartTypes)

const sameCells = (a = '', b = '') => a.replace(/['$]/g, '') === b.replace(/['$]/g, '')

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
    if (!original && !row.valuesRange?.trim())
      throw new ChartSeriesError('needs-values', `The series "${name}" needs a values range.`, name)
    const data = await rangeData(read, row, original)
    entries.push({
      ...seriesPlot(original ?? entries.at(-1) ?? current[0]!),
      name: cutText(name, 255),
      values: original?.values ?? data.values!,
      blanks: original?.blanks,
      categories: original?.categories,
      color: original?.color,
      ...data,
      categoryFormat:
        !data.categoriesRef || sameCells(data.categoriesRef, original?.categoriesRef)
          ? original?.categoryFormat
          : undefined,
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
  if (switchRowColumn) return canTranspose(chart.series) ? undefined : SWITCH_PROBLEM
  const removed = new Set(entries.filter((e) => e.remove).map((e) => e.index))
  if (removed.size >= count && !entries.some((e) => e.index >= count))
    return 'a chart keeps at least one series'
  return undefined
}

const SWITCH_PROBLEM = 'Switch Row/Column needs 1 to 24 categories and series of the same length.'

/// editChart.seriesData as a chart edit: renames and repoints are per-series edits; an added
/// or removed series makes the whole set (`seriesSet`), as Select Data writes it.
export async function seriesDataEdit(
  current: readonly ChartSeriesVisualState[],
  { seriesData: entries = [], switchRowColumn }: SeriesChange,
  read: ChartRangeReader,
  seriesName: (n: number) => string,
): Promise<{ series: SeriesEdits } | { seriesSet: SeriesSet }> {
  if (switchRowColumn) {
    const live = await Promise.all(
      current.map(async (s) => ({ ...s, ...(await rangeData(read, {}, s)) })),
    )
    const seriesSet = transposeChartSeries(live, seriesName)
    if (!seriesSet) throw new Error(SWITCH_PROBLEM)
    return { seriesSet }
  }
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
    series.push({
      index: entry.index,
      ...(entry.name === undefined ? {} : { name: entry.name }),
      ...(await rangeData(read, entry)),
    })
  }
  return { series }
}
