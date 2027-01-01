// SPDX-License-Identifier: Apache-2.0
/**
 * The chart style fields addChart and setChart share, with design_apply's names
 * (docs/spec/agent-editors.md, Slides charts and tables for outside agents): `legend`,
 * `dataLabels`, `fontSize` (pt), `color` and `fontFamily` of the chart text, validated
 * here and mapped to the engine's options.
 */
import { chartColorAt, chartColorValues, type ChartColors } from '@gladoffice/platform/chart-colors'
import type { NewChartOptions } from '@gladoffice/pptx-engine'
import { GuidedError, requireHexColor, type Op } from '../ops/registry'

const LEGEND = { none: 'none', bottom: 'b', top: 't', right: 'r', left: 'l' } as const

/** Chart text size range (pt). */
const CHART_FONT_PT = [6, 72] as const

type ChartTextOptions = Pick<
  NewChartOptions,
  | 'legendPos'
  | 'dataLabels'
  | 'dataLabelFmt'
  | 'valAxisFmt'
  | 'catAxisHidden'
  | 'valAxisHidden'
  | 'catAxisTitle'
  | 'valAxisTitle'
  | 'defaultTextPt'
  | 'defaultTextColor'
  | 'fontFamily'
>

/** The chart text fields of an op (or a setChart patch) as engine options. */
export function chartTextFields(src: Record<string, unknown>, opName: string): ChartTextOptions {
  const out: ChartTextOptions = {}
  if (src.legend !== undefined) {
    const pos = LEGEND[src.legend as keyof typeof LEGEND]
    if (typeof src.legend !== 'string' || !pos) {
      throw new GuidedError(
        `op "${opName}": "legend" must be one of ${Object.keys(LEGEND).join(', ')}, got ${JSON.stringify(src.legend)}.`,
      )
    }
    out.legendPos = pos
  }
  for (const key of ['dataLabels', 'catAxisHidden', 'valAxisHidden'] as const) {
    const on = src[key]
    if (on === undefined) continue
    if (typeof on !== 'boolean')
      throw new GuidedError(`op "${opName}": "${key}" must be true or false.`)
    out[key] = on
  }
  for (const key of ['dataLabelFmt', 'valAxisFmt'] as const) {
    const code = src[key]
    if (code === undefined) continue
    if (typeof code !== 'string')
      throw new GuidedError(`op "${opName}": "${key}" must be a number format string such as "0%".`)
    out[key] = code
  }
  for (const key of ['catAxisTitle', 'valAxisTitle'] as const) {
    const title = src[key]
    if (title === undefined) continue
    if (typeof title !== 'string')
      throw new GuidedError(`op "${opName}": "${key}" must be a text; "" removes it.`)
    out[key] = title
  }
  if (src.fontSize !== undefined) {
    const pt = src.fontSize
    if (typeof pt !== 'number' || !(pt >= CHART_FONT_PT[0] && pt <= CHART_FONT_PT[1])) {
      throw new GuidedError(
        `op "${opName}": "fontSize" is the chart text size in pt, a number from ${CHART_FONT_PT[0]} to ${CHART_FONT_PT[1]}, got ${JSON.stringify(pt)}.`,
      )
    }
    out.defaultTextPt = pt
  }
  if (src.color !== undefined) {
    requireHexColor(src.color, opName, 'color')
    out.defaultTextColor = `#${String(src.color).replace('#', '').slice(0, 6)}`
  }
  if (src.fontFamily !== undefined) {
    if (typeof src.fontFamily !== 'string' || !src.fontFamily.trim()) {
      throw new GuidedError(`op "${opName}": "fontFamily" must be a typeface name.`)
    }
    out.fontFamily = src.fontFamily.trim()
  }
  return out
}

interface ChartColorOptions {
  colorScheme?: string[]
  seriesColors?: Record<string, string>
  pointColors?: Record<string, Record<string, string | null>>
}

/**
 * The colours of an op (or a setChart patch) as the engine's options, under whichever name they
 * came (docs/spec/agent-editors.md, Chart colours), a series' own `color`, design's way, among them.
 */
function chartColorFields(
  src: Record<string, unknown>,
  opName: string,
  kind: unknown,
): ChartColorOptions {
  const out: ChartColorOptions = {}
  const pie = typeof kind === 'string' && /^(?:pie|doughnut)/.test(kind)
  const own = Array.isArray(src.series)
    ? src.series.flatMap((s, i) => (s?.color == null || pie ? [] : [[i, s.color]]))
    : []
  const given: Record<string, unknown> = {
    ...src,
    ...(own.length ? { 'series[].color': Object.fromEntries(own) } : {}),
  }
  for (const name of ['colors', 'colorScheme', 'palette', 'seriesColors', 'series[].color']) {
    const colors = given[name]
    if (colors === undefined) continue
    const values = chartColorValues(colors)
    if (!values)
      throw new GuidedError(
        `op "${opName}": "${name}" is a list of "#RRGGBB" for the series in order (a pie's or doughnut's slices), or single ones by 0-based index: {"0":"#RRGGBB"}.`,
      )
    for (const c of values) requireHexColor(c, opName, name)
    if (Array.isArray(colors)) out.colorScheme = colors
    else if (pie && name !== 'seriesColors')
      out.pointColors = { 0: colors as Record<string, string> }
    else out.seriesColors = { ...out.seriesColors, ...(colors as Record<string, string>) }
  }
  return out
}

/** The colours of a new chart as one list with a place for each series or slice. */
export function newChartColors(op: Record<string, unknown>): (string | undefined)[] | undefined {
  const { colorScheme, seriesColors, pointColors } = chartColorFields(op, 'addChart', op.kind)
  if (!seriesColors && !pointColors) return colorScheme
  const single = { ...seriesColors, ...pointColors?.[0] } as ChartColors
  return ((pointColors ? op.categories : op.series) as unknown[]).map(
    (_, i) => chartColorAt(single, i) ?? (colorScheme && chartColorAt(colorScheme, i)),
  )
}

/** The setChart patch fields (the table guide documents each). */
const PATCH_FIELDS = new Set([
  'colors',
  'palette',
  'kind',
  'barDir',
  'categories',
  'series',
  'title',
  'colorScheme',
  'legend',
  'dataLabels',
  'dataLabelFmt',
  'valAxisFmt',
  'catAxisHidden',
  'valAxisHidden',
  'fontSize',
  'color',
  'fontFamily',
  'gridlines',
  'catAxisTitle',
  'valAxisTitle',
  'gapWidthPct',
  'holeSizePct',
  'switchRowCol',
  'pointColors',
  'seriesColors',
  'seriesShapes',
  'overlapPct',
  'minorGridlines',
  'catGridlines',
  'dataTable',
])

/** A setChart patch checked field by field and mapped to the engine's chart edit. */
export function chartPatch(op: Op, chartKind?: string): Record<string, unknown> {
  const patch = op.patch
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new GuidedError(
      'op "setChart" needs "patch": an object of the chart fields to change, e.g. {"series":[{"name":"Revenue","values":[1,2,3]}]}.',
    )
  }
  const src = patch as Record<string, unknown>
  const unknown = Object.keys(src).filter((k) => !PATCH_FIELDS.has(k))
  if (unknown.length) {
    throw new GuidedError(
      `op "setChart": patch field(s) ${unknown.map((k) => `"${k}"`).join(', ')} unknown; the patch takes ${[...PATCH_FIELDS].join(', ')}.`,
    )
  }
  const {
    legend: _l,
    dataLabels: _d,
    fontSize: _f,
    color: _c,
    fontFamily: _ff,
    colors: _cs,
    palette: _p,
    ...rest
  } = src
  if (Array.isArray(rest.series)) {
    const cats = Array.isArray(rest.categories) ? rest.categories.length : undefined
    for (const s of rest.series as Array<{ name?: unknown; values?: unknown }>) {
      if (
        !s ||
        !Array.isArray(s.values) ||
        s.values.some((v) => v !== null && typeof v !== 'number')
      ) {
        throw new GuidedError(
          'op "setChart": "series" is an array of {name, values:(number | null)[]}.',
        )
      }
      if (cats !== undefined && s.values.length !== cats) {
        throw new GuidedError(
          `op "setChart": series "${String(s.name)}" has ${s.values.length} values for ${cats} categories.`,
        )
      }
    }
  }
  const { pointColors: slices, ...colors } = chartColorFields(
    src,
    'setChart',
    src.kind ?? chartKind,
  )
  if (slices) {
    const own = rest.pointColors as ChartColorOptions['pointColors']
    rest.pointColors = { ...own, 0: { ...slices[0], ...own?.[0] } }
  }
  return { ...rest, ...colors, ...chartTextFields(src, 'setChart') }
}
