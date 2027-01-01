// SPDX-License-Identifier: Apache-2.0
// Editable charts (docs/spec/editors.md, Charts): the artboard's chart data as the
// engine's ChartModel, drawn by pptx-render's chart layout as SVG, so the editor, the
// exports and PowerPoint agree.
import {
  CHART_PALETTES,
  comboLayout,
  uid,
  type CanvasElement,
  type ChartData,
  type ChartElement,
} from '@gladoffice/artboard/model'
import type {
  ChartBook,
  ChartModel,
  EmuRect,
  NewChartKind,
  NewChartOptions,
} from '@gladoffice/pptx-engine'
import {
  buildChartNode,
  buildFileChartNode,
  HeuristicMetrics,
  resolveFill,
  type FontMetricsProvider,
  type RunStyle,
} from '@gladoffice/pptx-render'
import { chartSvg, type DataSpace, type MarkSeries } from './chart-svg'
import { canonical } from './save-compare'
import { EMU_PER_PX } from './units'

const LEGEND = { bottom: 'b', top: 't', right: 'r', left: 'l' } as const
const GRID = '#D9D9D9'
const hex = (c: string | null | undefined) =>
  c && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : undefined

/**
 * Artboard px against points: the layout draws 1 pt as 2 px (its 96 dpi baseline scaled
 * by 9525 / 6350), so the style fields' px are pt × 2 (docs/spec/editors.md, Charts).
 */
const PX_PER_PT = 2
/** a series line's width when the chart says none (the layout's own 1.5 pt) */
export const DEFAULT_LINE_WIDTH = 3
/** types whose every series is a line with points */
const lineFamily = (type: ChartData['type']) =>
  type === 'line' || type === 'scatter' || type === 'radar'
/** bars drawn flat (3-D bars keep square corners) */
const flatBars = (data: ChartData) =>
  (data.type === 'column' || data.type === 'bar' || data.type === 'combo') && !data.threeD

/** a scatter chart's x values; null where a category is blank or a text */
const xValues = (data: ChartData) =>
  data.categories.map((c) => (c.trim() && Number.isFinite(+c) ? +c : null))

/**
 * A series' values as they are drawn: none for a scatter chart's point without an x, which
 * the layout and the .pptx writer would each put somewhere of their own. With no x at all
 * both count the points 1 to n, as Excel does.
 */
function drawnValues(data: ChartData, values: (number | null)[]): (number | null)[] {
  const xs = data.type === 'scatter' ? xValues(data) : []
  const someX = xs.some((x) => x !== null)
  return values.map((v, i) =>
    v == null || !Number.isFinite(v) || (someX && xs[i] === null) ? null : v,
  )
}

/** A chart's categories, names and values as the .pptx writer takes them */
export const writtenData = (data: ChartData, series = data.series) => ({
  categories: [...data.categories],
  series: series.map((s) => ({ name: s.name, values: drawnValues(data, s.values) })),
})

/** The engine's model of a chart: what pptx-render lays out and the PPTX parser returns. */
export function chartModel(data: ChartData): ChartModel {
  const pie = data.type === 'pie' || data.type === 'doughnut'
  const combo = data.type === 'combo'
  const kind =
    data.type === 'column' || combo ? 'bar' : data.type === 'doughnut' ? 'pie' : data.type
  const scatter = data.type === 'scatter'
  // the style fields of a series drawn as a line
  const lineStyle = {
    marker: data.marker !== 'none',
    ...(data.lineWidth ? { lineWidthPt: data.lineWidth / PX_PER_PT } : {}),
  }
  const series = (pie ? data.series.slice(0, 1) : data.series).map((s) => ({
    name: s.name,
    values: drawnValues(data, s.values),
    ...(hex(s.color) ? { color: hex(s.color) } : {}),
    ...(s.pointColors?.some(hex) ? { pointColors: s.pointColors.map((c) => hex(c)) } : {}),
    ...(scatter ? { xValues: xValues(data) } : {}),
    ...(lineFamily(data.type) ? lineStyle : {}),
  }))
  // a combo: each series columns or a line, on the primary or the secondary axis
  const layout = combo ? comboLayout(data) : []
  layout.forEach((l, i) => {
    if (l.line) Object.assign(series[i]!, { plotKind: 'line', ...lineStyle })
    if (l.secondary) Object.assign(series[i]!, { secondaryAxis: true })
  })
  const line = layout.some((l) => l.secondary) ? true : undefined
  const threeD = !!data.threeD && (pie ? data.type === 'pie' : kind === 'bar' && !combo)
  const axis = (title: string | undefined, grid: boolean, numFmt?: string) => ({
    ...(numFmt ? { numFmt } : {}),
    ...(title ? { title } : {}),
    ...(grid ? { gridColor: hex(data.gridColor) ?? GRID } : {}),
  })
  return {
    kind,
    ...(data.type === 'column' || combo ? { barDir: 'col' as const } : {}),
    ...(line ? { valAxis2: {} } : {}),
    ...(threeD && pie ? { pseudo3D: true, rotXDeg: 30 } : {}),
    ...(threeD && !pie
      ? {
          pseudo3D: true,
          bar3D: {
            rotX: 15,
            rotY: 20,
            depthPct: 100,
            rAngAx: true,
            gapDepthPct: 150,
            serAxLabels: false,
          },
        }
      : {}),
    ...(data.type === 'bar' ? { barDir: 'bar' as const } : {}),
    grouping:
      data.grouping === 'stacked'
        ? 'stacked'
        : data.grouping === 'percent'
          ? 'percentStacked'
          : kind === 'bar'
            ? 'clustered'
            : 'standard',
    ...(data.grouping && data.grouping !== 'clustered' ? { overlapPct: 100 } : {}),
    categories: [...data.categories],
    series,
    ...(data.legend !== 'none' ? { legendPos: LEGEND[data.legend] } : {}),
    ...(data.dataLabels ? { dataLabels: true } : {}),
    ...(data.dataLabelFmt ? { dataLabelFmt: data.dataLabelFmt } : {}),
    // 1.2 times the chart's text, as saved designs have it; the engine's own default is 18 pt
    ...(data.title
      ? { title: data.title, titlePt: 1.2 * (data.fontSize ? data.fontSize / PX_PER_PT : 10) }
      : {}),
    ...(data.type === 'doughnut' ? { holePct: 50 } : {}),
    ...(scatter ? { scatterStyle: 'lineMarker' } : {}),
    ...(data.type === 'radar' ? { radarStyle: 'marker' as const } : {}),
    ...(!pie
      ? {
          valAxis: axis(data.axisTitles?.value, !!data.gridlines, data.valAxisFmt),
          catAxis: axis(data.axisTitles?.category, false),
        }
      : {}),
    themePalette: CHART_PALETTES[data.palette ?? 'office'].map((c) => c.toUpperCase()),
    hasStylePart: true,
    ...(data.fontFamily ? { fontFamily: data.fontFamily } : {}),
    ...(data.fontSize ? { defaultTextPt: data.fontSize / PX_PER_PT } : {}),
    ...(hex(data.color) ? { defaultTextColor: hex(data.color) } : {}),
    ...(hex(data.background) ? { bgFill: { type: 'solid', color: hex(data.background)! } } : {}),
  } as ChartModel
}

/** Text widths from the browser's own font engine (the fonts the SVG is drawn with). */
class CanvasMetrics extends HeuristicMetrics {
  constructor(private ctx: { font: string; measureText(t: string): { width: number } }) {
    super()
  }
  override measure(text: string, style: RunStyle): number {
    this.ctx.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.fontSizePx}px "${style.fontFamily}", sans-serif`
    return this.ctx.measureText(text).width
  }
}

let shared: FontMetricsProvider | undefined
function defaultMetrics(): FontMetricsProvider {
  if (shared) return shared
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(1, 1)
      : typeof document !== 'undefined'
        ? document.createElement('canvas')
        : null
  const ctx = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined
  return (shared = ctx ? new CanvasMetrics(ctx) : new HeuristicMetrics())
}

/** The chart drawn into a `width` × `height` px box (artboard px), as an SVG document. */
export function chartToSvg(
  data: ChartData,
  width: number,
  height: number,
  metrics: FontMetricsProvider = defaultMetrics(),
  extensions?: CanvasElement['extensions'],
): string {
  const file = fileModel(data, extensions)
  const build = file ? buildFileChartNode : buildChartNode
  const box = {
    x: 0,
    y: 0,
    w: width,
    h: height,
    rotationDeg: 0,
    flipH: false,
    flipV: false,
    centerX: width / 2,
    centerY: height / 2,
  }
  // the renderer scales from its 96 dpi baseline (9525 EMU a px); ours is 6350 EMU a px
  const vp = { widthPx: width, heightPx: height, scale: 9525 / EMU_PER_PX }
  const model = file ?? chartModel(data)
  const node = build('chart', 'chart', model, box, vp, metrics)
  if (!node) return ''
  // the chart area's fill and border and the plot's fill, as the slide builder sets them
  if (model.bgFill) node.bgFill = resolveFill(model.bgFill, vp)
  if (model.border)
    node.border = { color: model.border.color, widthPx: model.border.widthEmu / EMU_PER_PX }
  if (model.plotFill && node.plotRect) node.plotRect.fill = resolveFill(model.plotFill, vp)
  // each mark's series, for chart-focus (docs/spec/motion/build-batches.md, Chart focus)
  const series = seriesOfMarks(data, model, (m) => build('chart', 'chart', m, box, vp, metrics))
  const spaces = series ? dataSpaces(data, node, series) : []
  return chartSvg(node, {
    ...(series ? { series } : {}),
    ...(spaces.some(Boolean) ? { dataSpace: spaces } : {}),
    ...(FOCUS_BAND.has(data.type) ? { band: true } : {}),
    ...(data.marker ? { marker: data.marker } : {}),
    ...(data.barRadius && flatBars(data) ? { barRadius: data.barRadius } : {}),
    ...(data.type === 'bar' ? { horizontal: true } : {}),
    // the marks in groups by category, for chart animations (docs/spec/motion.md, 9.7)
    categories: data.categories.length,
    ...(data.type === 'radar' ? { polar: true } : {}),
  })
}

/** the chart types the focus band slides over (Chart focus) */
const FOCUS_BAND: ReadonlySet<ChartData['type']> = new Set([
  'column',
  'bar',
  'combo',
  'line',
  'area',
])

/** series k's colour in the layout that tells the marks' series apart */
const seriesKey = (k: number) => `#0A${k.toString(16).padStart(4, '0').toUpperCase()}`

/**
 * Each mark's series (Chart focus): the marks carry no series, so the chart is laid out a
 * second time with each series in a colour of its own (no point colours), and each mark's
 * series is read from its colour there; two or more series, not pies or doughnuts.
 */
function seriesOfMarks(
  data: ChartData,
  model: ChartModel,
  layout: (m: ChartModel) => ReturnType<typeof buildChartNode>,
): MarkSeries | undefined {
  if (data.series.length < 2 || data.type === 'pie' || data.type === 'doughnut') return undefined
  const keyed = layout({
    ...model,
    series: model.series.map(({ pointColors: _, ...s }, k) => ({ ...s, color: seriesKey(k) })),
  } as ChartModel)
  if (!keyed) return undefined
  const of = (c: string | undefined) => {
    const m = /^#0A([0-9A-F]{4})$/i.exec(c ?? '')
    return m ? parseInt(m[1]!, 16) : undefined
  }
  return {
    bars: keyed.bars.map((b) => of(b.color)),
    markers: keyed.markers.map((m) => of(m.color)),
    polylines: keyed.polylines.map((p) => of(p.color)),
  }
}

/**
 * The line series drawn in their data space, by polyline (Chart focus): an open line of a
 * line chart or a combo's line with a value at every category, whose points fit
 * px = (ax + bx·i, ay + by·value) within half a pixel
 */
function dataSpaces(
  data: ChartData,
  node: NonNullable<ReturnType<typeof buildChartNode>>,
  series: MarkSeries,
): (DataSpace | undefined)[] {
  const layout = data.type === 'combo' ? comboLayout(data) : []
  const n = data.categories.length
  return node.polylines.map((p, k) => {
    const s = series.polylines[k]
    if (s === undefined || p.closed || n < 2 || p.points.length !== 2 * n) return undefined
    if (!(data.type === 'line' || layout[s]?.line)) return undefined
    const values = data.series[s]?.values ?? []
    if (values.length < n || values.slice(0, n).some((v) => v == null || !Number.isFinite(v)))
      return undefined
    const v = values.slice(0, n) as number[]
    const lo = v.indexOf(Math.min(...v))
    const hi = v.indexOf(Math.max(...v))
    if (v[hi]! === v[lo]!) return undefined
    const at = (i: number) => [p.points[2 * i]!, p.points[2 * i + 1]!] as const
    const bx = (at(n - 1)[0] - at(0)[0]) / (n - 1)
    const ax = at(0)[0]
    const by = (at(hi)[1] - at(lo)[1]) / (v[hi]! - v[lo]!)
    const ay = at(lo)[1] - by * v[lo]!
    const fits = v.every((y, i) => {
      const [px, py] = at(i)
      return Math.abs(ax + bx * i - px) < 0.5 && Math.abs(ay + by * y - py) < 0.5
    })
    return fits ? { values: v, ax, bx, ay, by } : undefined
  })
}

/**
 * Can the artboard's chart model hold this chart? One plot of a supported type on one
 * value axis (or clustered columns with a line on a second axis), single-level
 * categories, 3-D only as clustered columns or bars or a pie, and no pie-of-pie, stock
 * or bubble data.
 */
export function chartRepresentable(m: ChartModel): boolean {
  // Preserve authored data/styles the editable model cannot hold via the SVG picture path.
  if (
    m.series.some(
      (s) =>
        s.linearTrendline ||
        (s.markerSizePt && s.markerSizePt !== 6) ||
        s.markerSymbol !== m.series[0]?.markerSymbol ||
        s.xValues?.some((v, i) => v !== m.series[0]?.xValues?.[i]),
    )
  )
    return false
  if (m.holePct && (m.holePct !== 50 || m.series.length > 1)) return false
  if (m.dataLabelCatName || m.dataLabelSeparator !== undefined || m.valAxis2?.numFmt) return false
  // labels outside the slices: the editable model draws them inside
  if (m.kind === 'pie' && (m.pieLabelPos === 'outEnd' || m.pieLabelPos === 'bestFit')) return false
  if (m.valAxis?.max !== undefined) return false
  if (!['bar', 'line', 'area', 'pie', 'scatter', 'radar'].includes(m.kind)) return false
  if (m.ofPie || m.area3D || m.stock || m.sunburst || m.categoryGroups?.length) return false
  // 3-D: clustered columns or bars, or a pie
  const bars3D = !!m.bar3D && m.kind === 'bar' && (m.grouping ?? 'clustered') === 'clustered'
  const pie3D = m.kind === 'pie' && !!m.pseudo3D && !m.holePct && !m.bar3D
  if ((m.pseudo3D || m.bar3D) && !bars3D && !pie3D) return false
  if ((m.kind === 'line' || m.kind === 'area') && m.grouping && m.grouping !== 'standard')
    return false
  if (!m.series.length || m.series.some((s) => s.bubbleSizes?.length || s.fromStock)) return false
  if (isCombo(m)) return true
  if (m.valAxis2) return false
  return m.series.every((s) => (!s.plotKind || s.plotKind === m.kind) && !s.secondaryAxis)
}

/** clustered columns with only the last series a line on the secondary axis */
function isCombo(m: ChartModel): boolean {
  return (
    m.kind === 'bar' &&
    m.barDir !== 'bar' &&
    (m.grouping ?? 'clustered') === 'clustered' &&
    !m.bar3D &&
    m.series.length > 1 &&
    m.series.every((s) => !s.plotKind || s.plotKind === 'bar' || s.plotKind === 'line') &&
    m.series.some((s) => s.plotKind === 'line')
  )
}

const POSITIONS = { t: 'top', b: 'bottom', l: 'left', r: 'right', tr: 'right' } as const

/** The artboard chart for an imported one (check chartRepresentable first). */
export function chartData(m: ChartModel): ChartData {
  const type: ChartData['type'] = isCombo(m)
    ? 'combo'
    : m.kind === 'bar'
      ? m.barDir === 'bar'
        ? 'bar'
        : 'column'
      : m.kind === 'pie'
        ? (m.holePct ?? 0) > 0
          ? 'doughnut'
          : 'pie'
        : (m.kind as ChartData['type'])
  const palette = m.themePalette?.length ? m.themePalette : CHART_PALETTES.office
  const lower = (c: string | undefined) => c?.toLowerCase()
  const scatter = type === 'scatter'
  const categories = scatter
    ? (m.series[0]?.xValues ?? []).map((v) => (v == null ? '' : String(v)))
    : [...m.categories]
  const series = m.series.map((s, i) => ({
    name: s.name ?? '',
    values: categories.map((_, k) => s.values[k] ?? null),
    // the theme's colour, written out, so the chart keeps its look on any palette
    color: lower(s.color) ?? lower(palette[(s.paletteIdx ?? i) % palette.length])!,
    ...(s.pointColors?.some(Boolean)
      ? { pointColors: categories.map((_, k) => lower(s.pointColors![k]) ?? null) }
      : {}),
    // a combo says how each series is drawn
    ...(type === 'combo'
      ? {
          plot: s.plotKind === 'line' ? ('line' as const) : ('column' as const),
          ...(s.secondaryAxis ? { secondary: true } : {}),
        }
      : {}),
  }))
  const grouping: ChartData['grouping'] =
    m.grouping === 'stacked' ? 'stacked' : m.grouping === 'percentStacked' ? 'percent' : 'clustered'
  return {
    ...importedStyle(m, type),
    type,
    ...(type === 'column' || type === 'bar' ? { grouping } : {}),
    ...(m.bar3D || (m.pseudo3D && type === 'pie') ? { threeD: true } : {}),
    categories,
    series,
    ...(m.title ? { title: m.title } : {}),
    legend: m.legendPos ? POSITIONS[m.legendPos] : 'none',
    ...(m.dataLabels ? { dataLabels: true } : {}),
    ...(m.dataLabelFmt ? { dataLabelFmt: m.dataLabelFmt } : {}),
    ...(m.valAxis?.numFmt ? { valAxisFmt: m.valAxis.numFmt } : {}),
    ...(m.valAxis?.gridColor ? { gridlines: true } : {}),
    ...(m.catAxis?.title || m.valAxis?.title
      ? {
          axisTitles: {
            ...(m.catAxis?.title ? { category: m.catAxis.title } : {}),
            ...(m.valAxis?.title ? { value: m.valAxis.title } : {}),
          },
        }
      : {}),
    ...(m.fontFamily ? { fontFamily: m.fontFamily } : {}),
    ...(m.defaultTextColor ? { color: m.defaultTextColor.toLowerCase() } : {}),
    ...(m.bgFill?.type === 'solid' && /^#[0-9a-f]{6}$/i.test(m.bgFill.color)
      ? { background: m.bgFill.color.toLowerCase() }
      : {}),
  }
}

const MARKERS = new Set<string>(['none', 'circle', 'square', 'diamond'])
const round2 = (v: number) => Math.round(v * 100) / 100

/**
 * The style fields an imported chart carries (docs/spec/editors.md, Charts › Style
 * fields): the first line series' width and points, an explicit major gridline colour and
 * the chart space's text size. A value that is the default stays absent.
 */
function importedStyle(m: ChartModel, type: ChartData['type']): Partial<ChartData> {
  const lines = m.series.filter((s) =>
    type === 'combo' ? s.plotKind === 'line' : lineFamily(type),
  )
  const first = lines[0]
  const out: Partial<ChartData> = {}
  const width = first?.lineWidthPt ? round2(first.lineWidthPt * PX_PER_PT) : undefined
  if (width && width !== DEFAULT_LINE_WIDTH && width >= 0.5 && width <= 24) out.lineWidth = width
  if (first) {
    const symbol = first.markerSymbol
    // markers off: no symbol and the plot's (or style's) default is none
    const off =
      first.marker === false ||
      (first.marker === undefined &&
        ((type === 'scatter' && /^(line|smooth|none)$/.test(m.scatterStyle ?? 'lineMarker')) ||
          (type === 'radar' && m.radarStyle !== 'marker')))
    if (symbol && MARKERS.has(symbol)) out.marker = symbol as ChartData['marker']
    else if (off) out.marker = 'none'
  }
  const grid = m.valAxis?.gridColor
  if (grid && !m.valAxis?.gridColorAuto && /^#[0-9a-f]{6}$/i.test(grid))
    out.gridColor = grid.toLowerCase()
  const size = m.defaultTextPt ? round2(m.defaultTextPt * PX_PER_PT) : undefined
  if (size && size >= 8 && size <= 120) out.fontSize = size
  return out
}

/** The engine's insert options for a chart at `offset` (EMU). */
export function chartOptions(data: ChartData, offset: EmuRect): NewChartOptions {
  const pie = data.type === 'pie' || data.type === 'doughnut'
  const bars = data.type === 'column' || data.type === 'bar'
  const kind: NewChartKind =
    data.type === 'combo'
      ? 'comboBarLine'
      : data.threeD && data.type === 'pie'
        ? 'pie3D'
        : bars
          ? data.grouping === 'stacked'
            ? 'barStacked'
            : data.grouping === 'percent'
              ? 'barPercentStacked'
              : data.threeD
                ? 'bar3D'
                : 'bar'
          : (data.type as Exclude<ChartData['type'], 'column' | 'bar' | 'combo'>)
  const palette = CHART_PALETTES[data.palette ?? 'office']
  const series = pie ? data.series.slice(0, 1) : data.series
  const up = (c: string | null | undefined) => hex(c)
  return {
    kind,
    ...(bars ? { barDir: data.type === 'bar' ? ('bar' as const) : ('col' as const) } : {}),
    ...(data.title ? { title: data.title } : {}),
    ...writtenData(data, series),
    offset,
    legendPos: data.legend === 'none' ? 'none' : LEGEND[data.legend],
    ...(data.dataLabels ? { dataLabels: true } : {}),
    dataLabelFmt: data.dataLabelFmt,
    valAxisFmt: data.valAxisFmt,
    ...(data.gridlines ? { gridlines: true } : {}),
    ...(data.axisTitles?.category ? { catAxisTitle: data.axisTitles.category } : {}),
    ...(data.axisTitles?.value ? { valAxisTitle: data.axisTitles.value } : {}),
    colorScheme: series.map((s, i) => up(s.color) ?? palette[i % palette.length]!.toUpperCase()),
    ...(series.some((s) => s.pointColors?.some((c) => up(c))) || pie
      ? {
          pointColors: series.map((s) =>
            pie
              ? data.categories.map(
                  (_, k) => up(s.pointColors?.[k]) ?? palette[k % palette.length]!.toUpperCase(),
                )
              : s.pointColors?.map((c) => up(c)),
          ),
        }
      : {}),
    ...(data.type === 'doughnut' ? { holeSizePct: 50 } : {}),
  }
}

/**
 * The chart area's fill and text colour, which `addChart` does not write: `c:spPr` and
 * `c:txPr` after `c:chart` in the chart part (their schema place).
 */
export function chartAreaXml(xml: string, data: ChartData): string {
  const bg = hex(data.background)
  const text = hex(data.color)
  const size = data.fontSize ? ` sz="${Math.round(data.fontSize * 50)}"` : ''
  if (!bg && !text && !size) return xml
  const fill = (c: string) => `<a:solidFill><a:srgbClr val="${c.slice(1)}"/></a:solidFill>`
  const spPr = bg ? `<c:spPr>${fill(bg)}</c:spPr>` : ''
  const txPr =
    text || size
      ? `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr${size}>${text ? fill(text) : ''}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
      : ''
  return xml.replace('</c:chart>', `</c:chart>${spPr}${txPr}`)
}

/** a series line's width in the chart part (EMU) */
const lineEmu = (data: ChartData) => Math.round((data.lineWidth ?? DEFAULT_LINE_WIDTH) * EMU_PER_PX)

/**
 * The style fields in a chart part `addChart` wrote (docs/spec/editors.md, Charts › Style
 * fields): each line series' width and `c:marker`, a radar's markers, and the major
 * gridlines' colour. Run after `comboXml`.
 */
export function chartStyleXml(xml: string, data: ChartData): string {
  const width = lineEmu(data)
  const marker =
    data.marker === 'none'
      ? '<c:marker><c:symbol val="none"/></c:marker>'
      : data.marker
        ? `<c:marker><c:symbol val="${data.marker}"/><c:size val="6"/></c:marker>`
        : ''
  // every series of a line, scatter or radar plot (a combo's lines are in its line plots)
  let out = xml.replace(/<c:(lineChart|scatterChart|radarChart)>[\s\S]*?<\/c:\1>/g, (plot) =>
    plot.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) =>
      ser
        .replace(/(<c:spPr><a:ln) w="\d+"/, `$1 w="${width}"`)
        .replace(/<\/c:spPr>/, `</c:spPr>${marker}`),
    ),
  )
  // a radar draws its points only in its marker style
  if (data.type === 'radar' && data.marker !== 'none')
    out = out.replace('<c:radarStyle val="standard"/>', '<c:radarStyle val="marker"/>')
  const grid = data.gridlines ? hex(data.gridColor) : undefined
  if (grid)
    out = out.replace(
      /<c:majorGridlines\/>/g,
      `<c:majorGridlines><c:spPr><a:ln><a:solidFill><a:srgbClr val="${grid.slice(1)}"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>`,
    )
  return out
}

/**
 * A combo chart as PowerPoint draws it: the engine writes the classic combo (the last
 * series a line on the secondary axis); this regroups its series into columns and lines
 * on the primary and the secondary axes as the chart says (`comboLayout`).
 */
export function comboXml(xml: string, data: ChartData): string {
  if (data.type !== 'combo') return xml
  const layout = comboLayout(data)
  const sers = [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map((m) => m[0])
  if (sers.length !== layout.length) return xml
  const fixed = sers.map((ser, i) => {
    const fill = /<a:solidFill>[\s\S]*?<\/a:solidFill>/.exec(ser)?.[0] ?? ''
    const spPr = layout[i]!.line
      ? `<c:spPr><a:ln w="${lineEmu(data)}">${fill}</a:ln></c:spPr>`
      : `<c:spPr>${fill}</c:spPr>`
    return ser.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, spPr)
  })
  const pick = (line: boolean, secondary: boolean) =>
    fixed.filter((_, i) => layout[i]!.line === line && layout[i]!.secondary === secondary).join('')
  const dLbls = /<c:dLbls>[\s\S]*?<\/c:dLbls>/.exec(xml)?.[0] ?? ''
  const gap = /<c:gapWidth val="\d+"\/>/.exec(xml)?.[0] ?? ''
  const catAx = /<c:catAx><c:axId val="111111111"\/>[\s\S]*?<\/c:catAx>/.exec(xml)?.[0]
  const valAx = /<c:valAx><c:axId val="222222222"\/>[\s\S]*?<\/c:valAx>/.exec(xml)?.[0]
  if (!catAx || !valAx) return xml
  const axes = (secondary: boolean) =>
    secondary
      ? '<c:axId val="333333333"/><c:axId val="444444444"/>'
      : '<c:axId val="111111111"/><c:axId val="222222222"/>'
  const bars = (secondary: boolean) => {
    const s = pick(false, secondary)
    return s
      ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${s}${dLbls}${gap}${axes(secondary)}</c:barChart>`
      : ''
  }
  const lines = (secondary: boolean) => {
    const s = pick(true, secondary)
    return s
      ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${s}${dLbls}<c:marker val="1"/>${axes(secondary)}</c:lineChart>`
      : ''
  }
  const second = layout.some((l) => l.secondary)
  const plot =
    bars(false) +
    bars(true) +
    lines(false) +
    lines(true) +
    catAx +
    valAx +
    (second
      ? '<c:valAx><c:axId val="444444444"/><c:scaling><c:orientation val="minMax"/></c:scaling>' +
        '<c:delete val="0"/><c:axPos val="r"/><c:crossAx val="333333333"/><c:crosses val="max"/></c:valAx>' +
        '<c:catAx><c:axId val="333333333"/><c:scaling><c:orientation val="minMax"/></c:scaling>' +
        '<c:delete val="1"/><c:axPos val="b"/><c:crossAx val="444444444"/></c:catAx>'
      : '')
  // everything from the first chart to the plot area's end (the engine's layout stays)
  const start = xml.indexOf('<c:barChart>')
  const end = xml.indexOf('</c:plotArea>')
  if (start < 0 || end < start) return xml
  const tail = xml.slice(start, end)
  // a plot area's own shape properties follow its axes: keep them
  const spPr = /(<c:spPr>(?:(?!<c:ser>)[\s\S])*?<\/c:spPr>)\s*$/.exec(tail)?.[1] ?? ''
  return xml.slice(0, start) + plot + spPr + xml.slice(end)
}

export const MARK = 'com.gladoffice.pptx'
/** What the picture of an object of the file carries (./carried) */
export const fileObjectMark = () => ({ [MARK]: { object: true } })
/**
 * What an imported chart element carries: every copy has it too, on any page or in any deck.
 * `look` is the file's chart without its data, `of` the chart's own fields it stands for.
 */
export const fileChartMark = (file: ChartModel, data: ChartData) => ({
  [MARK]: {
    chart: uid(),
    look: {
      of: lookOf(data),
      model: {
        ...file,
        ...(data.fontFamily ? { fontFamily: data.fontFamily } : {}),
        categories: [],
        series: file.series.map((s) => ({ ...s, values: [], xValues: undefined })),
      },
    },
  },
})

/** A chart's fields apart from the names and values a save puts into the file's own part (keepChart) */
const lookOf = (data: ChartData) =>
  canonical({
    ...data,
    categories: data.categories.length,
    series: data.series.map((s) => ({ ...s, name: '', values: s.values.length })),
  })

/** The file's own look with the chart's data, until a field the save would write again changes
 * (docs/spec/pptx-mapping.md, Charts) */
function fileModel(
  data: ChartData,
  extensions: CanvasElement['extensions'],
): ChartModel | undefined {
  const mark = extensions?.[MARK] as { look?: { of: string; model: ChartModel } } | undefined
  const look = mark?.look
  if (!look || look.of !== lookOf(data)) return undefined
  return {
    ...look.model,
    categories: [...data.categories],
    series: look.model.series.map((s, i) => ({
      ...s,
      name: data.series[i]!.name || undefined,
      values: drawnValues(data, data.series[i]!.values),
      ...(data.type === 'scatter' ? { xValues: xValues(data) } : {}),
    })),
  }
}

export const chartMark = (el: CanvasElement): unknown =>
  (el.extensions?.[MARK] as { chart?: unknown } | undefined)?.chart

/** Gives the chart of `el`, written as the part `chart`, its workbook (./chart-books). False when
 * it came from a file and has a new one with only its values. */
export interface ChartBooks {
  (el: ChartElement, chart: string): boolean
  /** the chart in `part` before this session's saves, for new data in place */
  first?(el: ChartElement, part: string): ChartBook
}
/** Without the file a chart came from, its workbook is not at hand. */
export const noChartBooks: ChartBooks = (el) => chartMark(el) === undefined
