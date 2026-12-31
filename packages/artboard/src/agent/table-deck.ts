// SPDX-License-Identifier: Apache-2.0
// A table as chart slides (docs/spec/conversions.md, 13), by rules: which column labels the
// rows, which columns share a chart, and the chart type the data asks for. No AI.
import { createChart } from '../chart/data'
import type { ArtboardDocument, ChartType, Page } from '../types'
import { createDocument, createPage, createText } from '../utils/factory'
import { LIMITS } from '../export/glad-limits'
import { fitScriptFonts } from './script-fonts'

const SIZE = { width: 1920, height: 1080 }
const MARGIN = 115
/** the most categories side by side as columns; more are the largest as bars */
const MAX_COLUMNS = 12
const MAX_BARS = 10
const MAX_WEDGES = 6
const MAX_SERIES = 4
/** columns whose largest values differ more than this do not share an axis */
const SAME_SCALE = 5
/** the share of a column's filled cells that must be numbers */
const NUMERIC = 0.8
/** a number column with one of these names counts or names the rows */
const ROW_KEY = /^(#|n[or]\.?|nº|id|index|key|code|zip|postcode)$|[ _-]id$/i

interface Column {
  name: string
  cells: string[]
  /** the numbers, null for an empty or other cell */
  values: (number | null)[]
  numeric: boolean
  /** what the values are of: "%", a currency sign, or '' */
  unit: string
  /** the values are not all of `unit` */
  mixed: boolean
}

/** 1,234.5 / 1.234,5 / 1 234 / (12) / 12 % / €12: null for anything else */
function numberIn(cell: string, comma: boolean): number | null {
  const bare = cell.replace(/^\((.*)\)$/, '-$1').replace(/[\s\p{Sc}%'’]/gu, '')
  const plain = comma ? bare.replace(/\./g, '').replace(',', '.') : bare.replace(/,/g, '')
  return /^[-+−]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(plain)
    ? Number(plain.replace('−', '-'))
    : null
}

function column(name: string, cells: string[]): Column {
  const filled = cells.filter(Boolean)
  // 12,5 and 1.234,56 have a decimal comma; 1,234 alone does not
  const comma =
    filled.some((c) => /\d,(\d{1,2}|\d{4,})\D*$|\.\d{3},\d|^\D*0,\d/.test(c)) &&
    !filled.some((c) => /,\d{3}\.|^[^,]*\.\d{1,2}\D*$/.test(c))
  const values = cells.map((c) => numberIn(c, comma))
  const count = values.filter((v) => v !== null).length
  const units = new Set(
    cells.flatMap((c, i) => (values[i] === null ? [] : [/[%\p{Sc}]/u.exec(c)?.[0] ?? ''])),
  )
  return {
    name,
    cells,
    values,
    numeric: count > 0 && count >= filled.length * NUMERIC && !ROW_KEY.test(name),
    unit: [...units][0] ?? '',
    mixed: units.size > 1,
  }
}

/** years, dates and months: rows in time, a line */
const TIME = [
  /^(1[89]|20)\d\d$/,
  /^\d{4}[-/.]\d{1,2}([-/.]\d{1,2})?([T ].*)?$/,
  /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/,
  /^(\d{4}[- ]?)?Q[1-4]([- ]?\d{4})?$/i,
  /^(\d{4}年(\d{1,2}月(\d{1,2}日)?)?|\d{1,2}月(\d{1,2}日)?)$/,
]
export const isTime = (cells: string[]) => TIME.some((re) => cells.every((c) => re.test(c)))

const peak = (c: Column) =>
  c.values.reduce<number>((most, v) => Math.max(most, Math.abs(v ?? 0)), 0)
/** a chart has no empty cells: columns filled in other rows have a chart of their own */
const sameRows = (a: Column, b: Column) =>
  a.values.every((v, i) => (v === null) === (b.values[i] === null))

const addsUp = ({ unit, values }: Column) => {
  const total = values.at(-1)
  const sum = values.slice(0, -1).reduce<number>((a, b) => a + (b ?? 0), 0)
  // 10 %, 20 %, 20 %, 50 % are four shares; their total would say 100 %
  return !!total && Math.abs(sum / total - 1) < 1e-6 && (unit !== '%' || Math.abs(total - 100) < 1)
}

/** the columns that share a chart: next to each other, in one unit and the same rows, of a like size */
function groups(columns: Column[]): Column[][] {
  const out: Column[][] = []
  for (const c of columns) {
    const last = out.at(-1)
    const peaks = [...(last ?? []), c].map(peak)
    if (
      last &&
      last.length < MAX_SERIES &&
      last[0]!.unit === c.unit &&
      sameRows(last[0]!, c) &&
      Math.max(...peaks) <= Math.min(...peaks) * SAME_SCALE
    )
      last.push(c)
    else out.push([c])
  }
  return out
}

function chartOf(columns: Column[], labels: string[], time: boolean) {
  const [first] = columns
  let rows = labels.map((_, i) => i).filter((i) => columns.some((c) => c.values[i] !== null))
  const values = rows.map((i) => first!.values[i] ?? 0)
  const sum = values.reduce((a, b) => a + b, 0)
  let type: ChartType = time ? 'line' : 'column'
  // shares of one whole, as 45 % or as a workbook's 0.45
  const whole = first!.unit === '%' ? 100 : 1
  if (
    !time &&
    columns.length === 1 &&
    rows.length > 1 &&
    rows.length <= MAX_WEDGES &&
    values.every((v) => v >= 0) &&
    Math.abs(sum / whole - 1) < 0.02
  )
    type = 'doughnut'
  else if (!time && rows.length > MAX_COLUMNS) {
    type = 'bar'
    rows = rows.sort((a, b) => (first!.values[b] ?? 0) - (first!.values[a] ?? 0)).slice(0, MAX_BARS)
    // a bar chart draws its first category at the bottom
    rows.reverse()
  }
  // the newest of a long record
  rows = rows.slice(-LIMITS.chartCategories)
  return {
    type,
    shown: rows.length,
    categories: rows.map((i) => labels[i]!),
    series: columns.map((c) => ({ name: named(c), values: rows.map((i) => c.values[i] ?? 0) })),
  }
}

/** a column's name with the currency its values are of, which the chart's numbers do not show */
const named = ({ name, unit, mixed }: Column) =>
  !unit || mixed || unit === '%' || name.includes(unit) ? name : `${name} (${unit})`

const text = (role: 'title' | 'subtitle', value: string, y: number, fontSize: number) =>
  createText({
    text: value,
    role,
    x: MARGIN,
    y,
    width: SIZE.width - MARGIN * 2,
    height: Math.ceil(fontSize * 1.25),
    fontSize,
    fontWeight: role === 'title' ? 700 : 400,
  })

/**
 * A chart for each group of the table's number columns, not yet placed, with the names of its
 * columns and how many of the rows it shows; `left`: the columns no chart shows, plain row
 * numbers aside; `mixed`: a column's values are of several units. The first row names the
 * columns. Null without a column of numbers.
 */
export function tableCharts(rows: string[][]) {
  const [head, ...body] = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
  if (!head || !body.length) return null
  const columns = (rows: string[][]) =>
    head.map((h, i) =>
      column(
        h || String(i + 1),
        rows.map((r) => r[i] ?? ''),
      ),
    )
  let all = columns(body)
  // a last row that adds up the others is no category of its own
  const counted = all.filter((c) => c.numeric)
  if (body.length > 3 && counted.length && counted.every(addsUp)) {
    body.pop()
    all = columns(body)
  }
  const differ = (c: Column) => new Set(c.cells).size === c.cells.length
  const label =
    all.find((c, i) => i === 0 && isTime(c.cells)) ??
    all.find((c) => !c.numeric && c.cells[0] && !ROW_KEY.test(c.name) && differ(c)) ??
    all.find((c) => !c.numeric && c.cells[0])
  const numbers = all.filter((c) => c.numeric && c !== label)
  if (!numbers.length) return null
  const labels = label?.cells ?? body.map((_, i) => String(i + 1))
  const time = !!label && isTime(labels)
  const charts = groups(numbers).map((group) => {
    const { type, shown, ...data } = chartOf(group, labels, time)
    const chart = createChart({ type })
    delete chart.chart.title
    const values = data.series.flatMap((s) => s.values)
    const digits = Math.max(0, ...values.map((v) => `${v}`.split('.')[1]?.length ?? 0))
    const format = (most: number) => {
      if (group[0]!.unit !== '%') return digits ? '' : '#,##0'
      return `0${digits ? `.${'0'.repeat(Math.min(digits, most))}` : ''}"%"`
    }
    Object.assign(chart.chart, data, {
      legend: group.length > 1 || type === 'doughnut' ? 'bottom' : 'none',
      ...(format(1) ? { dataLabelFmt: format(4), valAxisFmt: format(1) } : {}),
      dataLabels: data.categories.length * group.length <= MAX_COLUMNS,
    })
    return {
      chart,
      name: group.map(named).join(', '),
      unit: group[0]!.unit,
      shown,
      of: group[0]!.values.filter((v) => v !== null).length,
    }
  })
  const counts = (c: Column) =>
    ROW_KEY.test(c.name) && c.cells.every((cell, i) => cell === String(i + 1))
  const left = all.filter((c) => c !== label && !numbers.includes(c) && !counts(c))
  const mixed = numbers.some((c) => c.mixed)
  return { charts, rows: body.length, left: left.length, mixed }
}

/** The table's numbers as slides: its name, then its charts. Null without a column of numbers. */
export function tableDeck(rows: string[][], name: string): ArtboardDocument | null {
  const table = tableCharts(rows)
  if (!table) return null
  const page = (role: Page['role'], ...elements: Page['elements']): Page => ({
    ...createPage('#ffffff'),
    role,
    elements,
  })
  const pages = [page('title', text('title', name, SIZE.height / 2 - 72, 115))]
  for (const { chart, name, shown, of } of table.charts) {
    const height = SIZE.height - 260 - 80
    Object.assign(chart, { x: MARGIN, y: 260, width: SIZE.width - MARGIN * 2, height })
    chart.chart.fontSize = 28
    // a slide with some of the rows says so
    const some = shown < of ? [text('subtitle', `${shown} / ${table.rows}`, 175, 36)] : []
    pages.push(page('content', text('title', name, 80, 72), ...some, chart))
  }
  fitScriptFonts(pages)
  return { ...createDocument({ name, ...SIZE }), kind: 'deck', pages }
}
