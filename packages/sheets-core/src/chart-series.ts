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
  type ChartGridValue,
  type ChartSeriesVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { blanksOf } from '@gladoffice/xlsx-gateway/glad/chart-values'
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

/// editChart.seriesData, as the op schema has it.
export interface SeriesDataEntry {
  readonly index: number
  readonly name?: string | undefined
  readonly valuesRange?: string | undefined
  readonly categoriesRange?: string | undefined
  readonly sheetId?: string | undefined
  readonly remove?: boolean | undefined
}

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

/// Whether a chart's series may be replaced as a whole. The engine also rebuilds a bar and line
/// combo, but only from entries that name each series' plot and axis, and a chart read from a
/// file does not say which axis a series is on: its lines would turn into bars.
export const seriesReplaceable = (chartTypes: readonly string[]): boolean =>
  chartTypes.length === 1 && chartSupportsSeriesReplace(chartTypes)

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

const reshapes = (count: number, entries: readonly SeriesDataEntry[]) =>
  entries.some((entry) => entry.remove || entry.index >= count)

/// Why editChart.seriesData cannot apply to a chart with these series and plot types, if it cannot.
export function seriesDataProblem(
  count: number,
  chartTypes: readonly string[],
  entries: readonly SeriesDataEntry[],
): string | undefined {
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
  if (!reshapes(count, entries)) return undefined
  if (!seriesReplaceable(chartTypes))
    return 'adding or removing a series needs a chart with one plot (not a combo chart)'
  const removed = new Set(entries.filter((e) => e.remove).map((e) => e.index))
  if (removed.size >= count && !entries.some((e) => e.index >= count))
    return 'a chart keeps at least one series'
  return undefined
}

/// editChart.seriesData as a chart edit: renames and repoints are per-series edits; an added
/// or removed series makes the whole set (`seriesSet`), as Select Data writes it.
export async function seriesDataEdit(
  current: readonly ChartSeriesVisualState[],
  entries: readonly SeriesDataEntry[],
  read: ChartRangeReader,
  seriesName: (n: number) => string,
): Promise<{ series: SeriesEdits } | { seriesSet: SeriesSet }> {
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
