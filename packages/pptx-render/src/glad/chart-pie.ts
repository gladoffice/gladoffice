// SPDX-License-Identifier: Apache-2.0
/**
 * What upstream's pie does not draw (docs/spec/pptx-mapping.md, Charts): the rings of a doughnut
 * after its first, and labels outside the slices (c:dLblPos outEnd and bestFit). Upstream draws
 * every ring as a pie of its own; its wedges and their labels are then put where they belong.
 */
import type { ChartModel } from '@gladoffice/pptx-engine'
import type { PlacedBox } from '../coords'
import type { FontMetricsProvider } from '../metrics'
import type { ChartLabel, ChartRenderNode } from '../render-tree'
import type { Draw } from './chart'

type Wedge = NonNullable<ChartRenderNode['wedges']>[number]

/** A slice of one drawn pie, and the label upstream put on it */
interface Slice {
  wedge: Wedge
  /** the slice's middle direction */
  cos: number
  sin: number
  /** its offset from the pie's middle, for a radius of 1 (an exploded slice) */
  off: number
  label?: { text: ChartLabel; w: number; color: string; measure: (t: string) => number }
}

export function drawPie(
  model: ChartModel,
  draw: Draw,
  box: PlacedBox,
  metrics: FontMetricsProvider,
): ChartRenderNode | null {
  const outside = model.pieLabelPos === 'outEnd' || model.pieLabelPos === 'bestFit'
  if (model.ofPie || !(outside || (model.holePct && model.series.length > 1))) return draw(model)
  // a series without a positive value has no ring
  const drawn = model.series.filter((s) => s.values.some((v) => v != null && v > 0))
  const rings = (model.holePct ? drawn : model.series.slice(0, 1)).flatMap((s) => {
    const ring = { ...model, series: [s] }
    const node = draw(ring)
    return node ? [{ node, slices: slicesOf(node, ring, metrics) }] : []
  })
  const first = rings[0]?.node
  if (!first?.wedges?.length) return first ?? null
  // upstream's areas to click are those of the slices before they move
  delete first.picks
  let placed = 0
  rings.forEach(({ node, slices }, i) => {
    const texts = new Set(slices.map((s) => s.label?.text))
    const others = node.labels.filter((l) => !texts.has(l))
    if (outside && !model.plotLayout) shrinkToLabels(slices, model, box, topOf(node, others, model))
    // the rings share what the hole leaves, from the hole outwards
    for (const { wedge } of slices) {
      const hole = wedge.innerR
      const width = (wedge.outerR - hole) / rings.length
      wedge.innerR = hole + width * i
      wedge.outerR = wedge.innerR + width
    }
    const labels = slices.flatMap((s) => placeLabel(s, model, box))
    if (node === first) node.labels = [...labels, ...others]
    else {
      first.wedges!.push(...node.wedges!)
      first.labels.splice(placed, 0, ...labels)
    }
    placed += labels.length
  })
  return first
}

/** The slices of a drawn pie, each with the label whose middle stands on its middle line. */
function slicesOf(node: ChartRenderNode, model: ChartModel, metrics: FontMetricsProvider): Slice[] {
  const s = model.series[0]!
  const points = s.values.flatMap((v, i) => (v != null && v > 0 ? [i] : []))
  return (node.wedges ?? []).map((wedge, k) => {
    const mid = ((wedge.startDeg + wedge.sweepDeg / 2) * Math.PI) / 180
    const cos = Math.cos(mid)
    const sin = Math.sin(mid)
    const r = labelRadius(wedge)
    const point = points[k]!
    const measure = (l: ChartLabel) => (t: string) =>
      metrics.measure(t, {
        fontFamily: l.fontFamily ?? 'Calibri',
        fontSizePx: l.fontSizePx,
        bold: !!l.bold,
        italic: false,
      })
    const text = node.labels.find(
      (l) =>
        Math.abs(l.y + l.fontSizePx * 0.55 - (wedge.cy + sin * r)) < 0.01 &&
        Math.abs(l.x + measure(l)(l.text) / 2 - (wedge.cx + cos * r)) < 0.01,
    )
    const color =
      s.dLblOverrides?.find((o) => o.idx === point)?.color ??
      model.valAxis?.labelColor ??
      model.defaultTextColor ??
      (model.hasStylePart ? '#666666' : '#000000')
    return {
      wedge,
      cos,
      sin,
      off: (2 * Math.max(s.pointExplosionPct?.[point] ?? s.explosionPct ?? 0, 0)) / 100,
      ...(text
        ? { label: { text, w: measure(text)(text.text), color, measure: measure(text) } }
        : {}),
    }
  })
}

/** Where upstream puts a label: the middle of a ring's band, two thirds out in a pie */
const labelRadius = (w: Wedge) => (w.innerR > 0 ? (w.innerR + w.outerR) / 2 : w.outerR * 0.66)

/** The lowest text above the pie: the title, and a legend at the top */
function topOf(node: ChartRenderNode, others: ChartLabel[], model: ChartModel): number {
  const inLegend = (l: ChartLabel) =>
    node.swatches.some((s) => Math.abs(s.y - (l.y + l.fontSizePx * 0.25)) < 0.01)
  return others
    .filter((l) => (inLegend(l) ? model.legendPos === 't' : !model.titleOverlay))
    .reduce((y, l) => Math.max(y, l.y + l.fontSizePx * 1.2), 0)
}

/** PowerPoint shrinks the pie until its outside labels fit in the chart (they may run over a
 *  side legend, as in PowerPoint). */
function shrinkToLabels(slices: Slice[], model: ChartModel, box: PlacedBox, top: number): void {
  const edge = Math.max(6, Math.min(box.w, box.h) * 0.03) / 2
  const fits = () =>
    slices.every((s) => {
      const o = outsideBox(s, model, box)
      return (
        !o || (o.x >= edge && o.x + o.w <= box.w - edge && o.y >= top && o.y + o.h <= box.h - edge)
      )
    })
  const least = (slices[0]?.wedge.outerR ?? 0) * 0.3
  while ((slices[0]?.wedge.outerR ?? 0) > least && !fits())
    for (const { wedge, cos, sin, off } of slices) {
      const less = wedge.outerR * 0.03
      wedge.cx -= cos * off * less
      wedge.cy -= sin * off * less
      wedge.outerR -= less
      wedge.innerR *= 0.97
    }
}

function placeLabel(s: Slice, model: ChartModel, box: PlacedBox): ChartLabel[] {
  if (!s.label) return []
  const { text, w, color } = s.label
  const o = outsideBox(s, model, box)
  if (!o) {
    const r = labelRadius(s.wedge)
    text.x = s.wedge.cx + s.cos * r - w / 2
    text.y = s.wedge.cy + s.sin * r - text.fontSizePx * 0.55
    return [text]
  }
  return o.lines.map((line, k) => ({
    ...text,
    text: line,
    x: o.x + (o.w - o.widths[k]!) / 2,
    y: o.y + k * o.lineH + (o.lineH - text.fontSizePx * 1.1) / 2,
    color,
    ...(text.w === undefined ? {} : { w: o.widths[k]! }),
  }))
}

/** A label's place outside its slice; null when it stays inside. */
function outsideBox(s: Slice, model: ChartModel, box: PlacedBox) {
  if (!s.label) return null
  const { text, w: textW, measure } = s.label
  const lineH = text.fontSizePx * 1.2
  if (model.pieLabelPos !== 'outEnd' && !(model.pieLabelPos === 'bestFit' && !fitsInside(s, lineH)))
    return null
  // PowerPoint breaks a label wider than a fifth of the chart at its spaces
  const lines: string[] = []
  if (textW <= box.w / 5) lines.push(text.text)
  else
    for (const word of text.text.split(' ')) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word
      if (lines.length && measure(joined) <= box.w / 5) lines[lines.length - 1] = joined
      else lines.push(word)
    }
  const widths = lines.map(measure)
  const w = Math.max(...widths)
  const h = lines.length * lineH
  // the label's nearest edge a small gap off the rim, on the slice's middle line
  const { cx, cy } = s.wedge
  const reach = s.wedge.outerR + text.fontSizePx * 0.3
  let x = cx + s.cos * reach + ((s.cos - 1) * w) / 2
  let y = cy + s.sin * reach + ((s.sin - 1) * h) / 2
  // off the axes a corner can still cut the rim: push the label out until it is clear
  for (let k = 0; k < 4; k++) {
    const nx = Math.min(Math.max(cx, x), x + w) - cx
    const ny = Math.min(Math.max(cy, y), y + h) - cy
    const short = reach - Math.hypot(nx, ny)
    if (short <= 0.5) break
    x += s.cos * short
    y += s.sin * short
  }
  return { lines, widths, x, y, w, h, lineH }
}

function fitsInside({ wedge, cos, sin, label }: Slice, lineH: number): boolean {
  if (wedge.sweepDeg >= 359.999) return true
  const r = labelRadius(wedge)
  return [-1, 1].every((sx) =>
    [-1, 1].every((sy) => {
      const x = cos * r + (sx * label!.w) / 2
      const y = sin * r + (sy * lineH) / 2
      const deg = (Math.atan2(y, x) * 180) / Math.PI - wedge.startDeg
      const d = Math.hypot(x, y)
      return d <= wedge.outerR && d >= wedge.innerR && ((deg % 360) + 360) % 360 <= wedge.sweepDeg
    }),
  )
}
