// SPDX-License-Identifier: Apache-2.0
/**
 * Upstream's chart layout, with what PowerPoint draws and it does not
 * (docs/spec/pptx-mapping.md, Charts). Nothing here is inside upstream's builder: the model is
 * prepared before it, and the finished node is completed after it.
 */
import type { ChartModel } from '@gladoffice/pptx-engine'
import { buildChartNode as upstreamChartNode, dashArray } from '../build-chart'
import { ptToPx } from '../coords'
import type { ChartRenderNode } from '../render-tree'
import { drawLegendKeys } from './chart-legend'
import { drawPie } from './chart-pie'

type Series = ChartModel['series'][number]
export type Draw = (model: ChartModel) => ChartRenderNode | null

/** A chart whose data breaks the drawing is null, as one of an unknown kind: it must not
 *  make the whole file unopenable. */
export const buildChartNode: typeof upstreamChartNode = (id, sourceId, model, box, vp, ...rest) => {
  const draw: Draw = (m) => upstreamChartNode(id, sourceId, m, box, vp, ...rest)
  try {
    if (model.kind === 'pie') return drawPie(model, draw, box, rest[0])
    const drawn = legendInSeriesOrder(withTrendlines(model))
    const node = draw(drawn)
    if (!node || model.series.some((s) => s.fromStock)) return node
    drawLegendKeys(node, drawn, vp.scale)
    styleMarks(node, drawn, draw, vp.scale)
    return node
  } catch (error) {
    console.warn('A chart could not be drawn', error)
    return null
  }
}

/**
 * Each linear trendline of a scatter chart as a series of two points, listed after the others.
 * The chart's style then cannot say what every series draws, so each says it itself.
 */
function withTrendlines(model: ChartModel): ChartModel {
  if (model.kind !== 'scatter') return model
  const trends = model.series.flatMap((s, i) => trendSeries(s, i) ?? [])
  if (!trends.length) return model
  const style = model.scatterStyle ?? 'lineMarker'
  const lines = style.startsWith('line') || style.startsWith('smooth')
  const markers = style !== 'line' && style !== 'smooth' && style !== 'none'
  const n = model.series.length
  return {
    ...model,
    scatterStyle: 'lineMarker',
    series: [
      ...model.series.map((s) => ({
        ...s,
        noLine: s.noLine || !lines,
        marker: s.marker ?? markers,
        ...(style.startsWith('smooth') ? { smooth: true } : {}),
      })),
      ...trends,
    ],
    ...(model.legendOrder
      ? { legendOrder: [...model.legendOrder, ...trends.map((_, k) => n + k)] }
      : {}),
  }
}

function trendSeries(s: Series, i: number): Series | null {
  const trend = s.linearTrendline
  const pts = s.values.flatMap((y, k) => (y == null ? [] : [{ x: s.xValues?.[k] ?? k + 1, y }]))
  if (!trend || pts.length < 2) return null
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length
  const xx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0)
  if (!(xx > 0)) return null
  const slope = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / xx
  const ends = pts.reduce(([lo, hi], p) => [Math.min(lo, p.x), Math.max(hi, p.x)], [mx, mx])
  const color = trend.color ?? s.color
  return {
    name: trend.name ?? `Linear (${s.name ?? `Series${i + 1}`})`,
    xValues: ends,
    values: ends.map((x) => my + slope * (x - mx)),
    marker: false,
    dataLabels: false,
    paletteIdx: s.paletteIdx ?? i,
    lineWidthPt: trend.widthPt ?? 1.5,
    ...(color ? { color } : {}),
    ...(trend.dash ? { dash: trend.dash } : {}),
  }
}

/** Horizontal bars are listed bottom-up only beside a side legend; above or below the plot
 *  they go in series order. Upstream orders the entries of 3-D bars itself. */
function legendInSeriesOrder(model: ChartModel): ChartModel {
  const row = model.legendPos === 't' || model.legendPos === 'b'
  if (model.kind !== 'bar' || model.barDir !== 'bar' || !row || model.legendOrder || model.bar3D)
    return model
  return { ...model, legendOrder: model.series.map((_, i) => i) }
}

/**
 * A series' own marker (symbol, size, colour), and the line of a scatter or radar series
 * (width, dash). The marks do not say which series they belong to, so the chart is laid out
 * again with each series in a colour of its own and no legend.
 */
function styleMarks(node: ChartRenderNode, model: ChartModel, draw: Draw, scale: number): void {
  const ownLines = model.kind === 'scatter' || model.kind === 'radar'
  const styled = (s: Series) =>
    !!(s.markerSymbol || s.markerSizePt || s.markerColor) || (ownLines && !!s.lineWidthPt)
  if (!model.series.some(styled)) return
  const key = (i: number) => `#0A${i.toString(16).padStart(4, '0').toUpperCase()}`
  const { legendPos: _legend, ...rest } = model
  const keyed = draw({
    ...rest,
    series: model.series.map(({ pointColors: _colors, ...s }, i) => ({ ...s, color: key(i) })),
  })
  const byColor = new Map(model.series.map((s, i) => [key(i), s]))
  if (keyed?.markers.length === node.markers.length)
    node.markers = node.markers.map((m, i) => {
      const s = byColor.get(keyed.markers[i]!.color)
      if (!s || s.bubbleSizes?.length) return m
      return {
        ...m,
        r: s.markerSizePt ? ptToPx(s.markerSizePt / 2, scale) : m.r,
        color: s.markerColor ?? m.color,
        ...(s.markerSymbol ? { symbol: s.markerSymbol } : {}),
      }
    })
  if (ownLines && keyed?.polylines.length === node.polylines.length)
    node.polylines = node.polylines.map((p, i) => {
      const s = byColor.get(keyed.polylines[i]!.color)
      if (!s?.lineWidthPt) return p
      const widthPx = Math.max(1, ptToPx(s.lineWidthPt, scale))
      return { ...p, widthPx, ...(s.dash ? { dash: dashArray(s.dash, widthPx) } : {}) }
    })
}
