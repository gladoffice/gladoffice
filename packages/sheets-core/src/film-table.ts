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
  readonly formats?: Formats
  readonly date1904?: boolean
  /// Which way time runs: across the columns or down the rows; absent: as the table reads.
  readonly periods?: FilmPeriods
  /// The grid's rows and columns that the sheet hides, by hand or by a filter: left out.
  readonly hidden?: FilmHidden
}
export interface FilmHidden {
  readonly rows: readonly number[]
  readonly columns: readonly number[]
}

type Grid = readonly (readonly ChartGridValue[])[]
type Formats = readonly (readonly (string | undefined)[])[]

const isNumber = (v: ChartGridValue): boolean =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))

const YEAR = /(?<!\d)(?:19|20|21)\d\d(?!\d)/

/// Labels that name moments: what the chart code calls time (months, quarters, years, ISO
/// dates), or a year in each of them (`Q1 2024`, `Jan 2024`), which it does not read.
function timeLike(labels: readonly string[]): boolean {
  if (labels.length < 2) return false
  if (labels.every((l) => YEAR.test(l))) return true
  // the chart code asks for three labels before it says time; two months are time here too
  const asked = labels.length < 3 ? [...labels, ...labels] : labels
  return !!recommendCharts([['', 'v'], ...asked.map((l) => [l, 1])])?.items.some(
    (i) => i.reason === 'time',
  )
}

const blank = (v: ChartGridValue) => v === null || v === undefined || String(v).trim() === ''

/// What a heading of sums is called in the app's languages.
const TOTAL = new Set(
  (
    'total|totals|sum|grand total|total general|total général|total geral|totale|totale generale|' +
    'somma|suma|soma|somme|gesamt|gesamtsumme|summe|insgesamt|totaal|som|eindtotaal|razem|ogółem|' +
    'suma końcowa|celkem|součet|celkový součet|итого|всего|сумма|общий итог|المجموع|الإجمالي|' +
    'المجموع الكلي|الإجمالي الكلي|סה"כ|סה״כ|סך הכל|कुल|कुल योग|योग|jumlah|jumlah total|' +
    'jumlah besar|合計|総計|小計|総合計|合计|总计|小计|共计|總計|共計|합계|총계|총합계|소계|' +
    'รวม|ผลรวม|ยอดรวม|รวมทั้งหมด|tổng|tổng cộng|tổng số'
  ).split('|'),
)
/// One of these, or a name with Total after it, as Data › Subtotal writes (`North Total`).
function isTotal(v: ChartGridValue): boolean {
  if (typeof v !== 'string') return false
  const text = v
    .trim()
    .toLowerCase()
    .replace(/\s*[:：]$/, '')
  return TOTAL.has(text) || /\s(?:sub)?total$/.test(text)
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

const without = <T>(
  grid: readonly (readonly T[])[],
  rows: readonly number[],
  columns: readonly number[],
): T[][] =>
  grid.flatMap((row, r) => (rows.includes(r) ? [] : [row.filter((_, c) => !columns.includes(c))]))

/// The table in a grid of raw values, or null when there is nothing to chart. `left` counts
/// what is not in it: hidden rows and columns, totals, values added to another of the same
/// name and period, and a long table's values without a name or a period.
export function filmTable(given: Grid, options: FilmTableOptions = {}) {
  const { date1904 = false, periods, hidden = { rows: [], columns: [] } } = options
  const grid = without(given, hidden.rows, hidden.columns)
  const formats = options.formats && without(options.formats, hidden.rows, hidden.columns)
  const unseen =
    hidden.rows.filter((r) => given[r]?.some((v) => !blank(v))).length +
    hidden.columns.filter((c) => given.some((row) => !blank(row[c]))).length
  if (!grid.length) return null
  const long = longTable(grid, formats, date1904, periods)
  if (long) return { ...long, left: { ...long.left, hidden: unseen } }

  let rows = grid.flatMap((row, r) => (r && isTotal(row[0]) ? [r] : []))
  let columns = grid[0]!.flatMap((v, c) => (c && isTotal(v) ? [c] : []))
  // sums alone are a table too
  if (rows.length >= grid.length - 1) rows = []
  if (columns.length >= grid[0]!.length - 1) columns = []
  const table = wideTable(
    without(grid, rows, columns),
    formats && without(formats, rows, columns),
    date1904,
    periods,
  )
  return (
    table && { ...table, left: { hidden: unseen, totals: rows.length + columns.length, summed: 0 } }
  )
}

const isDate = (grid: Grid, formats: Formats | undefined, date1904: boolean) => {
  return (r: number, c: number) => {
    const v = grid[r]?.[c]
    return typeof v === 'number' && dateValueText(v, formats?.[r]?.[c], date1904) !== undefined
  }
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const CYCLES: readonly ((label: string) => number)[] = [
  (l) => (/^[a-z]+\.?$/i.test(l) ? MONTHS.indexOf(l.slice(0, 3).toLowerCase()) : -1),
  (l) => Number(/^(\d{1,2})月$/.exec(l)?.[1] ?? -1),
  (l) => Number(/^q([1-4])$/i.exec(l)?.[1] ?? -1),
]
/// Each label's place in the year when all are months, or all quarters, with no year.
const yearPlaces = (labels: readonly string[]): number[] | undefined =>
  CYCLES.map((place) => labels.map(place)).find((places) => places.every((n) => n >= 0))

/// A table of one value a row: of its three columns one holds the points in time, one the names
/// (text, each at several points in time) and the last of numbers the values. Null for any other.
function longTable(
  grid: Grid,
  formats: Formats | undefined,
  date1904: boolean,
  asked: FilmPeriods | undefined,
) {
  if (grid.length < 3 || grid.some((row) => row.length !== 3)) return null
  const dated = isDate(grid, formats, date1904)
  const at = grid.map((_, r) => r)
  const said = (c: number) => at.slice(1).filter((r) => !blank(grid[r]![c]))
  const text = (r: number, c: number) =>
    blank(grid[r]![c]) ? '' : displayText(grid[r]![c]!, formats?.[r]?.[c], date1904).trim()
  const numeric = [0, 1, 2].filter((c) => {
    const cells = said(c).filter((r) => !text(r, c).startsWith('#'))
    return cells.length > 0 && cells.every((r) => isNumber(grid[r]![c]) && !dated(r, c))
  })
  const value = numeric.at(-1)
  if (value === undefined) return null
  const labels = [0, 1, 2].filter((c) => c !== value)
  const period = [...labels]
    .reverse()
    .find(
      (c) =>
        said(c).every((r) => dated(r, c)) || timeLike([...new Set(said(c).map((r) => text(r, c)))]),
    )
  const name = labels.find((c) => c !== period)!
  if (period === undefined || numeric.includes(name)) return null

  const top = isNumber(grid[0]![value]) ? 0 : 1
  const body = at.slice(top)
  const own = body.filter((r) => !isTotal(grid[r]![name]) && !isTotal(grid[r]![period]))
  const named = (r: number) => !!text(r, name) && !!text(r, period)
  const kept = own.filter(named)
  const unnamed = own.filter((r) => isNumber(grid[r]![value]) && !named(r)).length
  const names = [...new Set(kept.map((r) => text(r, name)))]
  // a date whose format hides the year (`mmm`) is one moment only within its year
  const moment = (r: number) => {
    const bare = (formats?.[r]?.[period] ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '')
    if (!dated(r, period) || /[ye]/i.test(bare)) return text(r, period)
    return `${text(r, period)} ${displayText(grid[r]![period]!, 'yyyy', date1904)}`
  }
  const when = new Map<string, { sort: number | string; shown: string }>()
  for (const r of kept) {
    const v = grid[r]![period]!
    const sort = typeof v === 'number' ? v : text(r, period)
    const known = when.get(moment(r))
    if (!known || known.sort > sort) when.set(moment(r), { sort, shown: text(r, period) })
  }
  // text that sorts as time does, or by its place in the year; other labels keep the order they
  // come in
  const sorts = [...when.values()].every(
    ({ sort }) => typeof sort === 'number' || /^\d{4}(?:-\d\d){0,2}$/.test(sort),
  )
  const places = sorts ? undefined : yearPlaces([...when.keys()])
  const moments = [...when]
    .map(([key, { sort, shown }], i) => ({ key, shown, sort: sorts ? sort : (places?.[i] ?? 0) }))
    .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
  const twice = new Set(moments.map((m) => m.shown)).size < moments.length
  const periods = moments.map((m) => (twice ? m.key : m.shown))
  const values = names.map(() => periods.map((): number | null => null))
  const [row, column] = [names, moments.map((m) => m.key)].map(
    (list) => new Map(list.map((v, i) => [v, i])),
  )
  let summed = 0
  for (const r of kept) {
    const v = grid[r]![value]
    if (!isNumber(v)) continue
    const line = values[row!.get(text(r, name))!]!
    const p = column!.get(moment(r))!
    if (line[p] !== null) summed++
    line[p] = (line[p] ?? 0) + Number(v)
  }
  // a name at one point in time each: a wide table whose first column of numbers is years
  if (!values.some((own) => own.filter((v) => v !== null).length > 1)) return null
  const flip = asked === 'columns'
  const pattern = formats?.[kept.find((r) => isNumber(grid[r]![value]))!]?.[value]
  return {
    names: flip ? periods : names,
    periods: flip ? names : periods,
    values: flip ? periods.map((_, p) => values.map((own) => own[p]!)) : values,
    unit: unitOf(pattern),
    along: flip ? ('columns' as const) : ('rows' as const),
    ...(top && text(0, value) ? { title: text(0, value) } : {}),
    left: { totals: body.length - own.length, summed, unnamed },
  }
}

function wideTable(
  grid: Grid,
  formats: Formats | undefined,
  date1904: boolean,
  asked: FilmPeriods | undefined,
) {
  const dated = isDate(grid, formats, date1904)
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
    asked ??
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
