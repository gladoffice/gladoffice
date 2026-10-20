// SPDX-License-Identifier: Apache-2.0
// A chart from the pptx-render tree as a standalone SVG picture: what Slides shows for a
// chart its model cannot edit (docs/spec/pptx-mapping.md, Not yet editable). The chart
// part is saved as it was while the picture is left alone.
import { escapeXmlAttr } from '@gladoffice/pptx-engine'
import type { ChartRenderNode, RenderFill } from '@gladoffice/pptx-render'

const n = (v: number) => String(Math.round(v * 100) / 100)
/** colours come from the file: only plain colour syntax gets through */
const color = (c: string | undefined, fallback = 'none') =>
  c && /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i.test(c.trim()) ? c.trim() : fallback
const fillOf = (f: RenderFill | undefined, fallback?: string) =>
  f?.kind === 'solid'
    ? color(f.color)
    : f?.kind === 'gradient'
      ? color(f.stops[0]?.color)
      : f?.kind === 'pattern'
        ? color(f.fg)
        : color(fallback)
const dash = (d: number[] | undefined) =>
  d?.length ? ` stroke-dasharray="${d.map(n).join(' ')}"` : ''

/** One pie or doughnut wedge (12 o'clock = -90°, clockwise). */
function wedge(w: NonNullable<ChartRenderNode['wedges']>[number]): string {
  const at = (r: number, deg: number) => {
    const a = (deg * Math.PI) / 180
    return `${n(w.cx + r * Math.cos(a))} ${n(w.cy + r * Math.sin(a))}`
  }
  const sweep = Math.min(w.sweepDeg, 359.99)
  const end = w.startDeg + sweep
  const large = sweep > 180 ? 1 : 0
  const outer = `M${at(w.outerR, w.startDeg)}A${n(w.outerR)} ${n(w.outerR)} 0 ${large} 1 ${at(w.outerR, end)}`
  const inner =
    w.innerR > 0
      ? `L${at(w.innerR, end)}A${n(w.innerR)} ${n(w.innerR)} 0 ${large} 0 ${at(w.innerR, w.startDeg)}Z`
      : `L${n(w.cx)} ${n(w.cy)}Z`
  return `<path d="${outer}${inner}" fill="${w.noFill ? 'none' : color(w.color)}" stroke="${color(w.stroke, '#ffffff')}" stroke-width="${n(w.strokeWidthPx ?? 1)}"/>`
}

/** The artboard's chart style fields the layout has no say in (docs/spec/editors.md, Charts). */
export interface ChartSvgOptions {
  /** the points' shape; circles when absent */
  marker?: 'circle' | 'square' | 'diamond' | 'none'
  /** the bars' corner radius as a fraction of their thickness (0–0.5) */
  barRadius?: number
  /** horizontal bars: the thickness is the height */
  horizontal?: boolean
}

function marker(m: ChartRenderNode['markers'][number], shape: ChartSvgOptions['marker']): string {
  const fill = color(m.color)
  if (shape === 'square') {
    // the same area as the circle
    const h = m.r * 0.886
    return `<rect x="${n(m.x - h)}" y="${n(m.y - h)}" width="${n(2 * h)}" height="${n(2 * h)}" fill="${fill}"/>`
  }
  if (shape === 'diamond') {
    const d = m.r * 1.25
    return `<polygon points="${n(m.x)},${n(m.y - d)} ${n(m.x + d)},${n(m.y)} ${n(m.x)},${n(m.y + d)} ${n(m.x - d)},${n(m.y)}" fill="${fill}"/>`
  }
  return `<circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r)}" fill="${fill}"/>`
}

export function chartSvg(node: ChartRenderNode, options: ChartSvgOptions = {}): string {
  const radius = Math.min(0.5, Math.max(0, options.barRadius ?? 0))
  const { w, h } = node.box
  const out: string[] = []
  if (node.bgFill)
    out.push(`<rect width="${n(w)}" height="${n(h)}" fill="${fillOf(node.bgFill)}"/>`)
  const plot = node.plotRect
  if (plot)
    out.push(
      `<rect x="${n(plot.x)}" y="${n(plot.y)}" width="${n(plot.w)}" height="${n(plot.h)}" fill="${fillOf(plot.fill)}"` +
        (plot.borderColor
          ? ` stroke="${color(plot.borderColor)}" stroke-width="${n(plot.borderWidthPx ?? 1)}"`
          : '') +
        '/>',
    )
  for (const l of node.gridLines)
    out.push(
      `<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" stroke="${color(l.color)}" stroke-width="${n(l.widthPx ?? 1)}"${dash(l.dash)}/>`,
    )
  for (const p of node.paths ?? [])
    out.push(
      `<path d="${escapeXmlAttr(p.d)}" fill="${color(p.fill)}"` +
        (p.stroke ? ` stroke="${color(p.stroke)}" stroke-width="${n(p.strokeWidthPx ?? 1)}"` : '') +
        (p.dy ? ` transform="translate(0 ${n(p.dy)})"` : '') +
        '/>',
    )
  for (const b of node.bars) {
    const r = radius * (options.horizontal ? b.h : b.w)
    out.push(
      `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}"${r > 0 ? ` rx="${n(r)}"` : ''} fill="${fillOf(b.fill, b.color)}"/>`,
    )
  }
  for (const wd of node.wedges ?? []) out.push(wedge(wd))
  for (const p of node.polylines) {
    const pts = []
    for (let i = 0; i + 1 < p.points.length; i += 2)
      pts.push(`${n(p.points[i]!)},${n(p.points[i + 1]!)}`)
    const tag = p.closed ? 'polygon' : 'polyline'
    out.push(
      `<${tag} points="${pts.join(' ')}" fill="${p.closed ? color(p.fill) : 'none'}" stroke="${color(p.color)}" stroke-width="${n(p.widthPx)}" stroke-linejoin="round"${dash(p.dash)}/>`,
    )
  }
  for (const m of node.markers) out.push(marker(m, options.marker))
  for (const l of node.axisLines)
    out.push(
      `<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" stroke="${color(l.color)}" stroke-width="${n(l.widthPx)}"/>`,
    )
  for (const s of node.swatches)
    out.push(
      `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" fill="${color(s.color)}"/>`,
    )
  for (const l of node.labels) {
    const family = l.fontFamily ? `'${escapeXmlAttr(l.fontFamily)}', ` : ''
    const box =
      l.fill || l.stroke
        ? `<rect x="${n(l.x)}" y="${n(l.y)}" width="${n(l.w ?? 0)}" height="${n(l.fontSizePx * 1.3)}" fill="${color(l.fill)}" stroke="${color(l.stroke)}"/>`
        : ''
    const rotate = l.rotationDeg
      ? ` transform="rotate(${n(l.rotationDeg)} ${n(l.x)} ${n(l.y)})"`
      : ''
    out.push(
      `${box}<text x="${n(l.x)}" y="${n(l.y + l.fontSizePx * 0.9)}" font-family="${family}Calibri, Carlito, sans-serif" font-size="${n(l.fontSizePx)}" fill="${color(l.color, '#000000')}"${l.bold ? ' font-weight="700"' : ''}${l.italic ? ' font-style="italic"' : ''}${rotate}>${escapeXmlAttr(l.text)}</text>`,
    )
  }
  if (node.border)
    out.push(
      `<rect width="${n(w)}" height="${n(h)}" fill="none" stroke="${color(node.border.color)}" stroke-width="${n(node.border.widthPx)}"/>`,
    )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">${out.join('')}</svg>`
}
