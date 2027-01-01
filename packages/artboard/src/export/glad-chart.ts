// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// A chart read from a .glad file (gladoffice-file.ts): its data and options kept in shape.
import { CHART_MARKERS, CHART_STYLE_RANGES, type ChartElement } from '../types'
import { isFontFamilyName, isPlainColor } from '../text/runs'
import { CHART_PALETTES } from '../chart/data'
import { LIMITS } from './glad-limits'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const CHART_MARKER_SET = new Set<string>(CHART_MARKERS)
const inRange = (v: unknown, min: number, max: number): v is number =>
  finite(v) && v >= min && v <= max
const LEGENDS = new Set(['none', 'bottom', 'top', 'right', 'left'])
const GROUPINGS = new Set(['clustered', 'stacked', 'percent'])
const PALETTE_NAMES = new Set(Object.keys(CHART_PALETTES))

/** Keep a chart's data in shape: strings, finite numbers or null, colours, known options. */
export function sanitizeChart(el: ChartElement) {
  const c = el.chart as unknown as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, LIMITS.name) : '')
  const color = (v: unknown) => (isPlainColor(v) ? v : undefined)
  const categories = (c.categories as unknown[]).slice(0, LIMITS.chartCategories).map(str)
  const series = (c.series as unknown[]).slice(0, LIMITS.chartSeries).flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return []
    const s = raw as Record<string, unknown>
    const values = categories.map((_, i) => {
      const v = Array.isArray(s.values) ? s.values[i] : null
      return finite(v) ? v : null
    })
    const out: ChartElement['chart']['series'][number] = { name: str(s.name), values }
    const own = color(s.color)
    if (own) out.color = own
    if (Array.isArray(s.pointColors))
      out.pointColors = categories.map((_, i) => color((s.pointColors as unknown[])[i]) ?? null)
    // a combo chart's series layout (docs/spec/editors.md, Charts)
    if (s.plot === 'column' || s.plot === 'line') out.plot = s.plot
    if (typeof s.secondary === 'boolean') out.secondary = s.secondary
    return [out]
  })
  const axis = c.axisTitles as Record<string, unknown> | undefined
  el.chart = {
    type: c.type as ChartElement['chart']['type'],
    ...(GROUPINGS.has(c.grouping as string)
      ? { grouping: c.grouping as ChartElement['chart']['grouping'] }
      : {}),
    categories,
    series: series.length ? series : [{ name: '', values: categories.map(() => null) }],
    ...(c.title ? { title: str(c.title) } : {}),
    legend: LEGENDS.has(c.legend as string)
      ? (c.legend as ChartElement['chart']['legend'])
      : 'bottom',
    ...(c.threeD === true ? { threeD: true } : {}),
    ...(c.dataLabels === true ? { dataLabels: true } : {}),
    ...(c.dataLabelFmt ? { dataLabelFmt: str(c.dataLabelFmt) } : {}),
    ...(c.valAxisFmt ? { valAxisFmt: str(c.valAxisFmt) } : {}),
    ...(c.gridlines === true ? { gridlines: true } : {}),
    ...(axis && typeof axis === 'object' && (axis.category || axis.value)
      ? {
          axisTitles: {
            ...(axis.category ? { category: str(axis.category) } : {}),
            ...(axis.value ? { value: str(axis.value) } : {}),
          },
        }
      : {}),
    ...(PALETTE_NAMES.has(c.palette as string)
      ? { palette: c.palette as ChartElement['chart']['palette'] }
      : {}),
    ...(isFontFamilyName(c.fontFamily) ? { fontFamily: c.fontFamily } : {}),
    ...(color(c.background) ? { background: color(c.background) } : {}),
    ...(Number.isInteger(c.style) && (c.style as number) >= 1 && (c.style as number) <= 9
      ? { style: c.style as number }
      : {}),
    ...(color(c.color) ? { color: color(c.color) } : {}),
    // the style fields (docs/spec/editors.md, Charts › Style fields)
    ...(inRange(c.lineWidth, ...CHART_STYLE_RANGES.lineWidth) ? { lineWidth: c.lineWidth } : {}),
    ...(inRange(c.barRadius, ...CHART_STYLE_RANGES.barRadius) ? { barRadius: c.barRadius } : {}),
    ...(inRange(c.gapWidthPct, ...CHART_STYLE_RANGES.gapWidthPct)
      ? { gapWidthPct: c.gapWidthPct }
      : {}),
    ...(color(c.gridColor) ? { gridColor: color(c.gridColor) } : {}),
    ...(inRange(c.fontSize, ...CHART_STYLE_RANGES.fontSize) ? { fontSize: c.fontSize } : {}),
    ...(CHART_MARKER_SET.has(c.marker as string)
      ? { marker: c.marker as ChartElement['chart']['marker'] }
      : {}),
  }
}
