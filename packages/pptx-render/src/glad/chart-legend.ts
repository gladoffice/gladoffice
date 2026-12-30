// SPDX-License-Identifier: Apache-2.0
/**
 * PowerPoint's legend keys (docs/spec/pptx-mapping.md, Charts): a series drawn as a line shows
 * a sample of its line with its marker in the middle, one drawn as markers its marker alone.
 */
import type { ChartModel } from '@gladoffice/pptx-engine'
import { dashArray } from '../build-chart'
import { ptToPx } from '../coords'
import type { ChartLabel, ChartRenderNode } from '../render-tree'

type Series = ChartModel['series'][number]
type Swatch = ChartRenderNode['swatches'][number]

/** What a legend swatch shows instead of its square: a line across it, a marker at its middle */
export interface LegendKey {
  line?: { widthPx: number; dash?: number[] }
  marker?: { r: number; color: string; symbol?: string }
}

/** Upstream's gap between a legend key and its text (px) */
const KEY_GAP = 4

const near = (a: number, b: number) => Math.abs(a - b) < 0.01

/** The key left of a legend text: a swatch, or upstream's own sample of a line, which is taken
 *  out of the plot's lines and markers and becomes one. */
function keyOf(node: ChartRenderNode, label: ChartLabel): Swatch | undefined {
  const em = label.fontSizePx
  const right = label.x - KEY_GAP
  const swatch = node.swatches.find((s) => near(s.x + s.w, right) && near(s.y, label.y + em * 0.3))
  if (swatch) return swatch
  const cy = label.y + em * 0.55
  const line = node.polylines.find(
    ({ points: p }) => p.length === 4 && near(p[1]!, cy) && near(p[3]!, cy) && near(p[2]!, right),
  )
  if (!line) return undefined
  const x = line.points[0]!
  const w = right - x
  const marker = node.markers.find((m) => near(m.x, x + w / 2) && near(m.y, cy))
  node.polylines = node.polylines.filter((p) => p !== line)
  node.markers = node.markers.filter((m) => m !== marker)
  const key: Swatch = { x, y: label.y + em * 0.3, w, h: em * 0.5, color: line.color }
  node.swatches.push(key)
  return key
}

export function drawLegendKeys(node: ChartRenderNode, model: ChartModel, scale: number): void {
  if (!model.legendPos || model.kind === 'radar') return
  const entries = node.labels.flatMap((label) => {
    const key = keyOf(node, label)
    return key ? [{ label, key, grow: 0 }] : []
  })
  const order = model.legendOrder ?? model.series.map((_, i) => i)
  entries.forEach((entry, k) => {
    const i = order[k]
    const s = i === undefined ? undefined : model.series[i]
    const em = entry.label.fontSizePx
    if (!s || !styleKey(entry.key, s, model, em, scale)) return
    entry.grow = Math.max((entry.key.line ? em * 1.5 : em * 0.7) - entry.key.w, 0)
  })
  const inRow = model.legendPos === 't' || model.legendPos === 'b'
  for (const y of new Set(entries.map((e) => e.label.y))) {
    const row = entries.filter((e) => e.label.y === y)
    const grow = row.reduce((a, e) => a + e.grow, 0)
    // a row stays in the middle of the chart; with little room beside it the keys grow less
    const spare = inRow ? Math.max(2 * (row[0]!.key.x - KEY_GAP), 0) : grow
    const share = grow > spare ? spare / grow : 1
    let shift = inRow ? (-grow * share) / 2 : 0
    for (const { key, label, grow: g } of row) {
      key.x += shift
      key.w += g * share
      shift += g * share
      label.x += shift
    }
  }
}

function styleKey(key: Swatch, s: Series, model: ChartModel, em: number, scale: number): boolean {
  let line = (s.plotKind ?? model.kind) === 'line'
  let marker = !!s.marker
  if (model.kind === 'scatter') {
    if (s.bubbleSizes?.length) return false
    const style = model.scatterStyle ?? 'lineMarker'
    line = (style.startsWith('line') || style.startsWith('smooth')) && !s.noLine
    marker = s.marker ?? (style !== 'line' && style !== 'smooth' && style !== 'none')
    if (!line && s.markerColor) key.color = s.markerColor
  } else if (!line) return false
  if (line) {
    const widthPx = s.lineWidthPt
      ? Math.max(1, ptToPx(s.lineWidthPt, scale))
      : Math.max(1.5, ptToPx(model.hasStylePart ? 1.5 : 2.25, scale))
    key.line = { widthPx, ...(s.dash ? { dash: dashArray(s.dash, widthPx) } : {}) }
  }
  if (marker)
    key.marker = {
      // the marker keeps its size up to about the text's x-height
      r: Math.min(s.markerSizePt ? ptToPx(s.markerSizePt / 2, scale) : ptToPx(3, scale), em * 0.35),
      color: s.markerColor ?? key.color,
      ...(s.markerSymbol ? { symbol: s.markerSymbol } : {}),
    }
  return line || marker
}
