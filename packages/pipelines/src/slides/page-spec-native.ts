// SPDX-License-Identifier: Apache-2.0
/**
 * Native chart and table elements of the page spec (docs/spec/agent-editors.md, Slides
 * charts and tables for outside agents). They are built by running the slides ops
 * (`addChart`, `addTable`, `setTableStyle`, `setTableCell`) on the page, so the slide holds
 * the same PowerPoint chart and table `slides_apply` makes, never shapes posing as one.
 * A chart or table that cannot be built as written is an error, not a dropped element.
 */
import { TABLE_STYLE_PRESETS, type OpenedPptx } from '@gladoffice/pptx-engine'
import { runTxn, type Op } from '@gladoffice/pptx-ops'
import { asRecord, normColor, num, type SpecBase } from './spec-values'

const CHART_KINDS = [
  'bar',
  'barStacked',
  'line',
  'area',
  'pie',
  'doughnut',
  'scatter',
  'radar',
  'comboBarLine',
] as const
const LEGENDS = ['none', 'bottom', 'top', 'right', 'left'] as const

const MAX_CATEGORIES = 200
const MAX_SERIES = 24
const MAX_ROWS = 50
const MAX_COLS = 20
const SIZE_PT = { min: 6, max: 72, dflt: 14 }
const DEFAULT_TABLE_STYLE = 'lightGrid'

export interface SpecChart extends SpecBase {
  type: 'chart'
  kind: (typeof CHART_KINDS)[number]
  barDir?: 'bar'
  categories: string[]
  series: { name: string; values: number[]; color?: string }[]
  title?: string
  legend: (typeof LEGENDS)[number]
  dataLabels: boolean
  sizePt: number
  color?: string
  font?: string
  /** the series in order (slices of a pie or doughnut), or single ones by 0-based index */
  colors?: string[] | Record<string, string>
  holeSizePct?: number
  gapWidthPct?: number
  dataLabelFmt?: string
  valAxisFmt?: string
  catAxisTitle?: string
  valAxisTitle?: string
  catAxisHidden?: boolean
  valAxisHidden?: boolean
}

export interface SpecTable extends SpecBase {
  type: 'table'
  rows: string[][]
  header: boolean
  colWidths?: number[]
  style: string
  fill?: string
  headerFill?: string
  headerColor?: string
  borderColor?: string
  color?: string
  font?: string
  sizePt: number
  /** px between a cell's edges and its text */
  padding?: number
  valign?: 'top' | 'middle' | 'bottom'
}

const COMMON = ['type', 'name', 'x', 'y', 'w', 'h']
export const PAGE_FIELDS = new Set(['background', 'elements', 'notes', 'title', 'type', 'layout'])
const TEXT_FIELDS = [...COMMON, 'paragraphs', 'valign']
export const ELEMENT_FIELDS = {
  image: new Set([...COMMON, 'url']),
  text: new Set(TEXT_FIELDS),
  shape: new Set([...TEXT_FIELDS, 'shape', 'fill', 'stroke', 'flipH', 'flipV']),
}
/** `colors` and the names the ops' chart colours had (agent-editors.md, Chart colours) */
const COLOR_NAMES = ['colors', 'colorScheme', 'palette', 'seriesColors']
const AXIS_FLAGS = ['catAxisHidden', 'valAxisHidden'] as const
const AXIS_TEXTS = ['dataLabelFmt', 'valAxisFmt', 'catAxisTitle', 'valAxisTitle'] as const
const CHART_FIELDS = new Set([
  ...COMMON,
  ...COLOR_NAMES,
  ...AXIS_FLAGS,
  ...AXIS_TEXTS,
  'gapWidthPct',
  'kind',
  'barDir',
  'categories',
  'series',
  'title',
  'legend',
  'dataLabels',
  'sizePt',
  'color',
  'font',
  'holeSizePct',
])
const TABLE_FIELDS = new Set([
  ...COMMON,
  'rows',
  'header',
  'colWidths',
  'style',
  'fill',
  'headerFill',
  'headerColor',
  'borderColor',
  'color',
  'font',
  'sizePt',
  'padding',
  'valign',
])
/** Names agents bring from the slides ops or the design ops, and the spec's own name. */
const ALIASES: Record<string, string> = {
  numberFormat: 'valAxisFmt and dataLabelFmt',
  gapWidth: 'gapWidthPct',
  cellPadding: 'padding',
  fontSize: 'sizePt',
  fontFamily: 'font',
  chartType: 'kind',
  data: 'categories and series',
  cells: 'rows',
  columnWidths: 'colWidths',
  text: 'paragraphs: [{ runs: [{ text }] }]',
  width: 'w',
  height: 'h',
}

type Parsed<T> = { ok: true; el: T; warnings: string[] } | { ok: false; error: string }

export function unknownFields(
  el: Record<string, unknown>,
  known: Set<string>,
  i?: number,
): string[] {
  return Object.keys(el)
    .filter((k) => !known.has(k))
    .map(
      (k) =>
        `${i === undefined ? 'page' : 'element ' + i}: unknown field "${k}" ignored${ALIASES[k] ? ` (the spec calls it ${ALIASES[k]})` : ''}`,
    )
}

function sizePt(v: unknown, i: number): number | string {
  if (v === undefined) return SIZE_PT.dflt
  const n = num(v)
  if (n === undefined || n < SIZE_PT.min || n > SIZE_PT.max)
    return `element ${i}: "sizePt" is the text size in pt, ${SIZE_PT.min} to ${SIZE_PT.max}`
  return n
}

function optColor(el: Record<string, unknown>, key: string, i: number): string | undefined | Error {
  if (el[key] === undefined) return undefined
  const c = normColor(el[key])
  return c ?? new Error(`element ${i}: "${key}" must be #RRGGBB`)
}

function font(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined
}

export function parseChartElement(
  el: Record<string, unknown>,
  i: number,
  base: SpecBase,
): Parsed<SpecChart> {
  const fail = (why: string): Parsed<SpecChart> => ({ ok: false, error: `element ${i}: ${why}` })
  const kind = el.kind ?? 'bar'
  if (!(CHART_KINDS as readonly unknown[]).includes(kind))
    return fail(
      `chart "kind" must be one of ${CHART_KINDS.join(', ')}, got ${JSON.stringify(kind)}`,
    )
  const cats = el.categories
  if (!Array.isArray(cats) || cats.length === 0 || cats.length > MAX_CATEGORIES)
    return fail(`a chart needs "categories": 1 to ${MAX_CATEGORIES} labels`)
  const categories = cats.map((c) => String(c ?? ''))
  if (!Array.isArray(el.series) || el.series.length === 0 || el.series.length > MAX_SERIES)
    return fail(`a chart needs "series": 1 to ${MAX_SERIES} {name, values}`)
  const series: SpecChart['series'] = []
  for (const [k, raw] of el.series.entries()) {
    const s = asRecord(raw)
    const values = Array.isArray(s.values) ? s.values.map(num) : []
    if (!Array.isArray(s.values) || values.some((v) => v === undefined))
      return fail(`series ${k} needs "values": one number per category`)
    if (values.length !== categories.length) {
      return fail(
        `series ${k} ("${String(s.name ?? '')}") has ${values.length} values for ${categories.length} categories`,
      )
    }
    const own = normColor(s.color)?.slice(0, 7)
    if (s.color !== undefined && !own) return fail(`series ${k} "color" must be #RRGGBB`)
    series.push({
      name: String(s.name ?? `Series ${k + 1}`),
      values: values as number[],
      ...(own ? { color: own } : {}),
    })
  }
  const legend = el.legend ?? defaultLegend(kind as SpecChart['kind'], series.length)
  if (!(LEGENDS as readonly unknown[]).includes(legend))
    return fail(`"legend" must be one of ${LEGENDS.join(', ')}`)
  if (el.dataLabels !== undefined && typeof el.dataLabels !== 'boolean')
    return fail('"dataLabels" must be true or false')
  if (el.barDir !== undefined && el.barDir !== 'bar') return fail('"barDir" takes only "bar"')
  const size = sizePt(el.sizePt, i)
  if (typeof size === 'string') return { ok: false, error: size }
  const color = optColor(el, 'color', i)
  if (color instanceof Error) return { ok: false, error: color.message }
  let colors: SpecChart['colors']
  const given = COLOR_NAMES.find((name) => el[name] !== undefined)
  if (given) {
    const each = Object.entries(asRecord(el[given])).map(([k, c]) => [k, normColor(c)?.slice(0, 7)])
    if (!each.length || each.some(([k, c]) => !c || !/^\d+$/.test(k!)))
      return fail(
        `"${given}" is a list of #RRGGBB, or single ones by 0-based index {"0":"#RRGGBB"}`,
      )
    colors = Array.isArray(el[given]) ? each.map(([, c]) => c!) : Object.fromEntries(each)
  }
  const gap = el.gapWidthPct === undefined ? undefined : num(el.gapWidthPct)
  if (el.gapWidthPct !== undefined && !(gap !== undefined && gap >= 0 && gap <= 500))
    return fail('"gapWidthPct" is 0 to 500, the gap between bars in % of a bar')
  for (const key of AXIS_FLAGS)
    if (el[key] !== undefined && typeof el[key] !== 'boolean')
      return fail(`"${key}" must be true or false`)
  for (const key of AXIS_TEXTS)
    if (el[key] !== undefined && typeof el[key] !== 'string')
      return fail(`"${key}" must be a text${key.endsWith('Fmt') ? ' such as "0%" or "#,##0"' : ''}`)
  const hole = el.holeSizePct === undefined ? undefined : num(el.holeSizePct)
  if (hole !== undefined && (hole < 10 || hole > 90)) return fail('"holeSizePct" is 10 to 90')
  if (el.holeSizePct !== undefined && hole === undefined) return fail('"holeSizePct" is 10 to 90')
  const title = typeof el.title === 'string' && el.title.trim() ? el.title.trim() : undefined
  const face = font(el.font)
  return {
    ok: true,
    el: {
      type: 'chart',
      ...base,
      kind: kind as SpecChart['kind'],
      ...(el.barDir === 'bar' ? { barDir: 'bar' as const } : {}),
      categories,
      series,
      ...(title ? { title } : {}),
      legend: legend as SpecChart['legend'],
      dataLabels: el.dataLabels === true,
      sizePt: size,
      ...(color ? { color } : {}),
      ...(face ? { font: face } : {}),
      ...(colors ? { colors } : {}),
      ...(hole !== undefined ? { holeSizePct: hole } : {}),
      ...(gap !== undefined ? { gapWidthPct: gap } : {}),
      ...picked(el, [...AXIS_FLAGS, ...AXIS_TEXTS]),
    },
    warnings: unknownFields(el, CHART_FIELDS, i),
  }
}

/** The fields of `el` that are set, to hand on as they are. */
const picked = (el: object, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(el).filter(([k, v]) => keys.includes(k) && v !== undefined))

/** One series of a column, line or area chart is named by the title: no legend. */
function defaultLegend(kind: SpecChart['kind'], series: number): SpecChart['legend'] {
  return series === 1 && kind !== 'pie' && kind !== 'doughnut' ? 'none' : 'bottom'
}

export function parseTableElement(
  el: Record<string, unknown>,
  i: number,
  base: SpecBase,
): Parsed<SpecTable> {
  const fail = (why: string): Parsed<SpecTable> => ({ ok: false, error: `element ${i}: ${why}` })
  const raw = el.rows
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROWS)
    return fail(`a table needs "rows": 1 to ${MAX_ROWS} arrays of cell texts`)
  const rows: string[][] = []
  for (const [r, row] of raw.entries()) {
    if (!Array.isArray(row) || row.length === 0 || row.length > MAX_COLS)
      return fail(`row ${r} must be an array of 1 to ${MAX_COLS} cells (strings or numbers)`)
    rows.push(row.map((c) => (c == null ? '' : String(c))))
  }
  const cols = rows[0]!.length
  const ragged = rows.findIndex((r) => r.length !== cols)
  if (ragged >= 0)
    return fail(
      `row ${ragged} has ${rows[ragged]!.length} cells, row 0 has ${cols}; every row the same length`,
    )
  let colWidths: number[] | undefined
  if (el.colWidths !== undefined) {
    const list = Array.isArray(el.colWidths) ? el.colWidths.map(num) : []
    if (list.length !== cols || list.some((w) => w === undefined || w <= 0))
      return fail(`"colWidths" lists ${cols} positive px widths, one per column`)
    colWidths = list as number[]
  }
  const style = el.style ?? DEFAULT_TABLE_STYLE
  if (typeof style !== 'string' || !TABLE_STYLE_PRESETS[style])
    return fail(`"style" must be one of ${Object.keys(TABLE_STYLE_PRESETS).join(', ')}`)
  if (el.header !== undefined && typeof el.header !== 'boolean')
    return fail('"header" must be true or false')
  const size = sizePt(el.sizePt, i)
  if (typeof size === 'string') return { ok: false, error: size }
  const colors: Partial<
    Record<'fill' | 'headerFill' | 'headerColor' | 'borderColor' | 'color', string>
  > = {}
  for (const key of ['fill', 'headerFill', 'headerColor', 'borderColor', 'color'] as const) {
    const c = optColor(el, key, i)
    if (c instanceof Error) return { ok: false, error: c.message }
    if (c) colors[key] = c.slice(0, 7)
  }
  const face = font(el.font)
  const padding = el.padding === undefined ? undefined : num(el.padding)
  if (el.padding !== undefined && !(padding !== undefined && padding >= 0 && padding <= 200))
    return fail('"padding" is the px between a cell\'s edges and its text, 0 to 200')
  const { valign } = el
  if (valign !== undefined && valign !== 'top' && valign !== 'middle' && valign !== 'bottom')
    return fail('"valign" must be top, middle or bottom')
  return {
    ok: true,
    el: {
      type: 'table',
      ...base,
      rows,
      header: el.header !== false,
      ...(colWidths ? { colWidths } : {}),
      style,
      ...colors,
      ...(face ? { font: face } : {}),
      sizePt: size,
      ...(padding !== undefined ? { padding } : {}),
      ...(valign ? { valign } : {}),
    },
    warnings: unknownFields(el, TABLE_FIELDS, i),
  }
}

export function run(opened: OpenedPptx, ops: Op[], what: string): string[] {
  const r = runTxn(opened, { ops })
  if (!r.applied) {
    const f = r.failures?.[0]
    throw new Error(`${what} could not be built: ${f ? f.error : 'no ops applied'}`)
  }
  return (r.records ?? []).flatMap((rec) => rec.created ?? [])
}

type Offset = { x: number; y: number; cx: number; cy: number }

/** The chart as one addChart op on slide 0 of the page. */
export function addSpecChart(opened: OpenedPptx, el: SpecChart, offset: Offset): void {
  run(
    opened,
    [
      {
        op: 'addChart',
        target: { slide: 0 },
        kind: el.kind,
        // the spec's bar is a column chart unless it says barDir "bar"; the op's lies down
        ...(el.barDir ? { barDir: el.barDir } : el.kind === 'bar' ? { barDir: 'col' } : {}),
        categories: el.categories,
        series: el.series,
        offset,
        ...(el.title ? { title: el.title } : {}),
        ...picked(el, ['colors', 'holeSizePct', 'gapWidthPct', ...AXIS_FLAGS, ...AXIS_TEXTS]),
        legend: el.legend,
        dataLabels: el.dataLabels,
        fontSize: el.sizePt,
        ...(el.color ? { color: el.color } : {}),
        ...(el.font ? { fontFamily: el.font } : {}),
      },
    ],
    'chart',
  )
}

/** The table as addTable, then its style and every cell's text. */
export function addSpecTable(opened: OpenedPptx, el: SpecTable, offset: Offset): void {
  const rows = el.rows.length
  const cols = el.rows[0]!.length
  const colWidthsEmu = el.colWidths && scaled(el.colWidths, offset.cx)
  const [id] = run(
    opened,
    [
      {
        op: 'addTable',
        target: { slide: 0 },
        rows,
        cols,
        offset,
        ...(colWidthsEmu ? { colWidthsEmu } : {}),
      },
    ],
    'table',
  )
  const target = { slide: 0, el: id! }
  const headCells = Array.from({ length: cols }, (_, col) => ({ row: 0, col }))
  const ops: Op[] = [{ op: 'setTableStyle', target, styleName: el.style }]
  if (!el.header) ops.push({ op: 'setTableStyle', target, firstRow: false })
  if (el.fill) ops.push({ op: 'setTableStyle', target, shadingColor: el.fill })
  if (el.header && el.headerFill)
    ops.push({ op: 'setTableStyle', target, shadingColor: el.headerFill, cells: headCells })
  if (el.borderColor) {
    ops.push({
      op: 'setTableStyle',
      target,
      borderColor: el.borderColor,
      borderWidthPt: 1,
      borderPreset: 'all',
    })
  }
  el.rows.forEach((cells, row) =>
    cells.forEach((text, col) => {
      const head = el.header && row === 0
      const color = head ? (el.headerColor ?? el.color) : el.color
      ops.push({
        op: 'setTableCell',
        target,
        row,
        col,
        paragraphs: [
          {
            runs: [
              {
                text,
                fontSize: el.sizePt,
                ...(head ? { bold: true } : {}),
                ...(color ? { color } : {}),
                ...(el.font ? { fontFamily: el.font } : {}),
              },
            ],
          },
        ],
      })
      if (el.valign) ops.push({ op: 'setTableCellAnchor', target, row, col, anchor: el.valign })
    }),
  )
  if (el.padding !== undefined) {
    const emu = Math.round((el.padding * offset.cx) / el.w)
    ops.push({
      op: 'setTableCellMargins',
      target,
      cells: el.rows.flatMap((cells, row) => cells.map((_, col) => ({ row, col }))),
      margins: { l: emu, r: emu, t: emu, b: emu },
    })
  }
  run(opened, ops, 'table')
}

/** Relative widths scaled to whole EMU that sum to `total`. */
function scaled(parts: number[], total: number): number[] {
  const sum = parts.reduce((a, b) => a + b, 0)
  const out = parts.map((p) => Math.max(1, Math.floor((p / sum) * total)))
  out[out.length - 1]! += total - out.reduce((a, b) => a + b, 0)
  return out
}

/** Text a chart or table shows, for the outline and placeholder checks. */
export function nativeText(el: SpecChart | SpecTable): string[] {
  if (el.type === 'table') return el.rows.flat()
  return [el.title ?? '', ...el.categories, ...el.series.map((s) => s.name)].filter(Boolean)
}

/** Colours a chart or table paints with, for the palette check. */
export function nativeColors(el: SpecChart | SpecTable): (string | undefined)[] {
  if (el.type === 'chart')
    return [el.color, ...Object.values(el.colors ?? {}), ...el.series.map((s) => s.color)]
  return [el.fill, el.headerFill, el.headerColor, el.borderColor, el.color]
}
