// SPDX-License-Identifier: Apache-2.0
/// A cell range as the table of a chart film (docs/spec/data-film.md, The table): names,
/// periods and a value for each pair. The film itself is made from it by
/// `@gladoffice/artboard/video/data-film`.
import {
  recommendCharts,
  hasNumericYearAxis,
} from '@gladoffice/xlsx-gateway/domain/chart-recommend'
import {
  chartDataFromValues,
  type ChartGridValue,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { dateValueText, displayText } from './display-text'
import { patternSections } from './number-format'

export type FilmPeriods = 'columns' | 'rows'

interface FilmTableOptions {
  /// The cells' number formats, in the grid's shape; missing ones are General.
  readonly formats?: readonly (readonly (string | undefined)[])[]
  readonly date1904?: boolean
  /// Which way time runs: across the columns or down the rows; absent: as the table reads.
  readonly periods?: FilmPeriods
}

const isNumber = (v: ChartGridValue): boolean =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))

const YEAR = /(?<!\d)(?:19|20|21)\d\d(?!\d)/

/// Labels that name moments: what the chart code calls time (months, quarters, years, ISO
/// dates), or a year in each of them (`Q1 2024`, `Jan 2024`), which it does not read.
function timeLike(labels: readonly string[]): boolean {
  if (labels.length < 2) return false
  if (labels.every((l) => YEAR.test(l))) return true
  return !!recommendCharts([['', 'v'], ...labels.map((l) => [l, 1])])?.items.some(
    (i) => i.reason === 'time',
  )
}

const isYear = (v: ChartGridValue): boolean =>
  isNumber(v) && Number.isInteger(Number(v)) && Number(v) >= 1900 && Number(v) <= 2199

/// Rising whole years beside other numbers, in the first of `cells` (rows or columns): headings
/// the chart code takes for data when their corner is named.
function yearHeading(cells: readonly (readonly ChartGridValue[])[]): boolean {
  const [first, ...body] = cells
  const years = first!.slice(1)
  return (
    body.length > 0 &&
    years.length > 0 &&
    typeof first![0] === 'string' &&
    years.every((v, i) => isYear(v) && (i === 0 || Number(v) > Number(years[i - 1]))) &&
    body.some((row) => isNumber(row[1]) && !isYear(row[1]))
  )
}

/// What a value's number format writes round it, and its decimals.
function unitOf(pattern: string | undefined) {
  if (!pattern || pattern === 'General') return {}
  const section = patternSections(pattern)[0] ?? pattern
  const bare = section.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')
  const decimals = /\.(0+)/.exec(bare)?.[1]?.length ?? 0
  // a comma after the last digit shows thousands: the film has its own short unit
  if (/[0#?],+(?![0#?])/.test(bare)) return { decimals }
  const shown = /^(\D*)\d(?:[\d.,\s'’]*\d)?(.*)$/su.exec(displayText(1, section, false))
  if (!shown) return {}
  if (bare.includes('%')) return { percent: true, decimals }
  const [prefix, suffix] = [shown[1]!.trim(), shown[2]!.trimEnd()]
  return { decimals, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) }
}

/// The table in a grid of raw values, or null when there is nothing to chart.
export function filmTable(
  grid: readonly (readonly ChartGridValue[])[],
  options: FilmTableOptions = {},
) {
  const { formats, date1904 = false } = options
  const dated = (r: number, c: number) => {
    const v = grid[r]?.[c]
    return typeof v === 'number' && dateValueText(v, formats?.[r]?.[c], date1904) !== undefined
  }
  // a date is a label, never an amount
  const cells = grid.map((row, r) =>
    row.map((v, c) => (dated(r, c) ? displayText(v as number, formats?.[r]?.[c], date1904) : v)),
  )
  let parsed = chartDataFromValues(cells)
  if (!parsed) return null
  if (hasNumericYearAxis(parsed))
    parsed = chartDataFromValues(cells, { numericCategoryColumn: true }) ?? parsed
  const { byRow, hasHeaderRow, hasCategoryColumn } = parsed
  const turned = cells[0]!.map((_, c) => cells.map((row) => row[c] ?? null))
  const yearColumn = yearHeading(turned)
  const top = (byRow ? hasCategoryColumn : hasHeaderRow) || yearColumn || yearHeading(cells)
  const side = (byRow ? hasHeaderRow : hasCategoryColumn) || yearColumn
  const [r0, c0] = [top ? 1 : 0, side ? 1 : 0]
  const text = (r: number, c: number) => {
    const v = cells[r]?.[c]
    return v === null || v === undefined ? '' : displayText(v, formats?.[r]?.[c], date1904).trim()
  }
  const width = Math.max(...cells.map((row) => row.length))
  const rows = cells.map((_, r) => r).slice(r0)
  const columns = Array.from({ length: width - c0 }, (_, c) => c + c0)
  const across = top ? columns.map((c) => text(0, c)) : []
  const down = side ? rows.map((r) => text(r, 0)) : []

  const acrossTime = top && (columns.every((c) => dated(0, c)) || timeLike(across))
  const downTime = side && (rows.every((r) => dated(r, 0)) || timeLike(down))
  const periods: FilmPeriods =
    options.periods ??
    (acrossTime !== downTime
      ? acrossTime
        ? 'columns'
        : 'rows'
      : rows.length === 1 && columns.length > 1
        ? 'rows'
        : 'columns')
  const flip = periods === 'rows'
  const [nameAt, periodAt] = flip ? [columns, rows] : [rows, columns]
  const cell = (n: number, p: number) => (flip ? cells[p]?.[n] : cells[n]?.[p])
  const number = (n: number, p: number): number | null => {
    const v = cell(n, p)
    return isNumber(v ?? null) ? Number(v) : null
  }
  const kept = nameAt.filter((n) => periodAt.some((p) => number(n, p) !== null))
  const shown = periodAt.filter((p) => kept.some((n) => number(n, p) !== null))
  if (!kept.length) return null

  const labels = { name: flip ? across : down, period: flip ? down : across }
  const label = (list: string[], from: readonly number[], at: number) =>
    list[from.indexOf(at)] ?? ''
  const periodLabels = shown.map((p) => label(labels.period, periodAt, p))
  // the heading of one column of values says what they are, not when
  const heading =
    shown.length === 1 && !YEAR.test(periodLabels[0]!) && periodLabels[0]
      ? periodLabels[0]
      : undefined
  const first = kept
    .flatMap((n) => shown.map((p) => [n, p] as const))
    .find(([n, p]) => number(n, p) !== null)!
  const pattern = flip ? formats?.[first[1]]?.[first[0]] : formats?.[first[0]]?.[first[1]]
  return {
    names: kept.map((n, i) => label(labels.name, nameAt, n) || String(i + 1)),
    periods: heading ? [''] : periodLabels,
    values: kept.map((n) => shown.map((p) => number(n, p))),
    unit: unitOf(pattern),
    along: periods,
    ...(heading ? { title: heading } : {}),
  }
}
