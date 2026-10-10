// SPDX-License-Identifier: Apache-2.0
// Editable charts (docs/spec/editors.md, Charts): the artboard's chart data as the
// engine's ChartModel, drawn by pptx-render's chart layout as SVG, so the editor, the
// exports and PowerPoint agree.
import { CHART_PALETTES, type ChartData } from '@gladoffice/artboard/model'
import type { ChartModel, EmuRect, NewChartKind, NewChartOptions } from '@gladoffice/pptx-engine'
import {
  buildChartNode,
  HeuristicMetrics,
  type FontMetricsProvider,
  type RunStyle,
} from '@gladoffice/pptx-render'
import { chartSvg } from './chart-svg'
import { EMU_PER_PX } from './units'

const LEGEND = { bottom: 'b', top: 't', right: 'r', left: 'l' } as const
const GRID = '#D9D9D9'
const hex = (c: string | null | undefined) =>
  c && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : undefined

/** The engine's model of a chart: what pptx-render lays out and the PPTX parser returns. */
export function chartModel(data: ChartData): ChartModel {
  const pie = data.type === 'pie' || data.type === 'doughnut'
  const combo = data.type === 'combo'
  const kind =
    data.type === 'column' || combo ? 'bar' : data.type === 'doughnut' ? 'pie' : data.type
  const scatter = data.type === 'scatter'
  const series = (pie ? data.series.slice(0, 1) : data.series).map((s) => ({
    name: s.name,
    values: s.values.map((v) => (v == null || !Number.isFinite(v) ? null : v)),
    ...(hex(s.color) ? { color: hex(s.color) } : {}),
    ...(s.pointColors?.some(hex) ? { pointColors: s.pointColors.map((c) => hex(c)) } : {}),
    ...(scatter ? { xValues: data.categories.map((c) => (Number.isFinite(+c) ? +c : null)) } : {}),
    ...(data.type === 'line' || scatter || data.type === 'radar' ? { marker: true } : {}),
  }))
  // a combo's last series is a line on the secondary axis
  const line = combo && series.length > 1 ? series.at(-1) : undefined
  if (line) Object.assign(line, { plotKind: 'line', secondaryAxis: true, marker: true })
  const threeD = !!data.threeD && (pie ? data.type === 'pie' : kind === 'bar' && !combo)
  const axis = (title: string | undefined, grid: boolean) => ({
    ...(title ? { title } : {}),
    ...(grid ? { gridColor: GRID } : {}),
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
    ...(data.title ? { title: data.title } : {}),
    ...(data.type === 'doughnut' ? { holePct: 50 } : {}),
    ...(scatter ? { scatterStyle: 'lineMarker' } : {}),
    ...(data.type === 'radar' ? { radarStyle: 'marker' as const } : {}),
    ...(!pie
      ? {
          valAxis: axis(data.axisTitles?.value, !!data.gridlines),
          catAxis: axis(data.axisTitles?.category, false),
        }
      : {}),
    themePalette: CHART_PALETTES[data.palette ?? 'office'].map((c) => c.toUpperCase()),
    hasStylePart: true,
    ...(data.fontFamily ? { fontFamily: data.fontFamily } : {}),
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
): string {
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
  const model = chartModel(data)
  const node = buildChartNode('chart', 'chart', model, box, vp, metrics)
  if (!node) return ''
  // the chart area's fill, as the slide builder sets it
  if (model.bgFill?.type === 'solid') node.bgFill = { kind: 'solid', color: model.bgFill.color }
  return chartSvg(node)
}

/**
 * Can the artboard's chart model hold this chart? One plot of a supported type on one
 * value axis, single-level categories, no 3-D, no pie-of-pie, no stock or bubble data.
 */
export function chartRepresentable(m: ChartModel): boolean {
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
  const last = m.series.at(-1)
  return (
    m.kind === 'bar' &&
    m.barDir !== 'bar' &&
    (m.grouping ?? 'clustered') === 'clustered' &&
    !m.bar3D &&
    m.series.length > 1 &&
    last?.plotKind === 'line' &&
    !!last.secondaryAxis &&
    m.series.slice(0, -1).every((s) => (!s.plotKind || s.plotKind === 'bar') && !s.secondaryAxis)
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
  }))
  const grouping: ChartData['grouping'] =
    m.grouping === 'stacked' ? 'stacked' : m.grouping === 'percentStacked' ? 'percent' : 'clustered'
  return {
    type,
    ...(type === 'column' || type === 'bar' ? { grouping } : {}),
    ...(m.bar3D || (m.pseudo3D && type === 'pie') ? { threeD: true } : {}),
    categories,
    series,
    ...(m.title ? { title: m.title } : {}),
    legend: m.legendPos ? POSITIONS[m.legendPos] : 'none',
    ...(m.dataLabels ? { dataLabels: true } : {}),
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
    categories: [...data.categories],
    series: series.map((s) => ({ name: s.name, values: s.values as number[] })),
    offset,
    legendPos:
      data.legend === 'none'
        ? 'none'
        : ({ bottom: 'b', top: 't', right: 'r', left: 'l' } as const)[data.legend],
    ...(data.dataLabels ? { dataLabels: true } : {}),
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
  if (!bg && !text) return xml
  const fill = (c: string) => `<a:solidFill><a:srgbClr val="${c.slice(1)}"/></a:solidFill>`
  const spPr = bg ? `<c:spPr>${fill(bg)}</c:spPr>` : ''
  const txPr = text
    ? `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr>${fill(text)}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
    : ''
  return xml.replace('</c:chart>', `</c:chart>${spPr}${txPr}`)
}
