// SPDX-License-Identifier: Apache-2.0
// A chart from the pptx-render tree as a standalone SVG picture: what the new Slides
// shows when a deck with charts is opened there anyway (docs/spec/pptx-mapping.md).
// The chart's data is not editable there; compatibility mode keeps it.
import type { ChartRenderNode, RenderFill } from '@gladoffice/pptx-render'

const n = (v: number) => String(Math.round(v * 100) / 100)
const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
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

export function chartSvg(node: ChartRenderNode): string {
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
      `<path d="${esc(p.d)}" fill="${color(p.fill)}"` +
        (p.stroke ? ` stroke="${color(p.stroke)}" stroke-width="${n(p.strokeWidthPx ?? 1)}"` : '') +
        (p.dy ? ` transform="translate(0 ${n(p.dy)})"` : '') +
        '/>',
    )
  for (const b of node.bars)
    out.push(
      `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${fillOf(b.fill, b.color)}"/>`,
    )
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
  for (const m of node.markers)
    out.push(`<circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r)}" fill="${color(m.color)}"/>`)
  for (const l of node.axisLines)
    out.push(
      `<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" stroke="${color(l.color)}" stroke-width="${n(l.widthPx)}"/>`,
    )
  for (const s of node.swatches)
    out.push(
      `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" fill="${color(s.color)}"/>`,
    )
  for (const l of node.labels) {
    const family = l.fontFamily ? `'${esc(l.fontFamily)}', ` : ''
    const box =
      l.fill || l.stroke
        ? `<rect x="${n(l.x)}" y="${n(l.y)}" width="${n(l.w ?? 0)}" height="${n(l.fontSizePx * 1.3)}" fill="${color(l.fill)}" stroke="${color(l.stroke)}"/>`
        : ''
    const rotate = l.rotationDeg
      ? ` transform="rotate(${n(l.rotationDeg)} ${n(l.x)} ${n(l.y)})"`
      : ''
    out.push(
      `${box}<text x="${n(l.x)}" y="${n(l.y + l.fontSizePx * 0.9)}" font-family="${family}Calibri, Carlito, sans-serif" font-size="${n(l.fontSizePx)}" fill="${color(l.color, '#000000')}"${l.bold ? ' font-weight="700"' : ''}${l.italic ? ' font-style="italic"' : ''}${rotate}>${esc(l.text)}</text>`,
    )
  }
  if (node.border)
    out.push(
      `<rect width="${n(w)}" height="${n(h)}" fill="none" stroke="${color(node.border.color)}" stroke-width="${n(node.border.widthPx)}"/>`,
    )
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}">${out.join('')}</svg>`
}
