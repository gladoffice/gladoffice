// SPDX-License-Identifier: Apache-2.0
// A chart from the pptx-render tree as a standalone SVG picture: what Slides shows for a
// chart its model cannot edit (docs/spec/pptx-mapping.md, Not yet editable). The chart
// part is saved as it was while the picture is left alone.
import { cssFamily } from '@gladoffice/fonts/fallback'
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
interface ChartSvgOptions {
  /** the points' shape; circles when absent */
  marker?: 'circle' | 'square' | 'diamond' | 'none'
  /** the bars' corner radius as a fraction of their thickness (0–0.5) */
  barRadius?: number
  /** horizontal bars: the thickness is the height */
  horizontal?: boolean
  /**
   * The number of categories: the marks are drawn in groups an animation plays on
   * (docs/spec/motion.md, 9.7): each category's bars and points in
   * `<g data-para-index="i">`, the rest (lines, areas, wedges, 3-D faces) in `n`'s.
   */
  categories?: number
  /** the points belong to no category (radar webs, whose points go round) */
  polar?: boolean
  /**
   * Each mark's series, in the node's order (chart.ts `seriesOfMarks`): the marks are tagged
   * `data-motion-part="series-k"` for chart-focus (docs/spec/motion/build-batches.md, Chart focus)
   */
  series?: MarkSeries
  /** one hidden band behind the category slot 0, `data-motion-part="band"` (Chart focus) */
  band?: boolean
  /** a line series drawn in its data space, by polyline index (chart.ts `dataSpaces`) */
  dataSpace?: (DataSpace | undefined)[]
}

/** each bar's, marker's and polyline's series (undefined: none known) */
export interface MarkSeries {
  bars: (number | undefined)[]
  markers: (number | undefined)[]
  polylines: (number | undefined)[]
}

/**
 * A line in its data space (x the category index, y the value) and the map onto the plot:
 * px = (ax + bx·i, ay + by·value)
 */
export interface DataSpace {
  values: number[]
  ax: number
  bx: number
  ay: number
  by: number
}

/** a mark's series tag */
const tag = (k: number | undefined) => (k === undefined ? '' : ` data-motion-part="series-${k}"`)
/** a number in data space: up to 8 significant digits */
const dn = (v: number) => String(+v.toPrecision(8))

/**
 * A line in data space as a closed there-and-back outline (its points, back to the first,
 * Z), the form the player's `pts` writes, with a stroke that does not scale
 */
function dataLine(
  p: ChartRenderNode['polylines'][number],
  space: DataSpace,
  series: number | undefined,
): string {
  const count = space.values.length
  const order = [
    ...Array.from({ length: count }, (_, i) => i),
    ...Array.from({ length: count - 1 }, (_, i) => count - 2 - i),
  ]
  const d = 'M' + order.map((i) => `${i} ${dn(space.values[i]!)}`).join('L') + 'Z'
  return (
    `<g transform="matrix(${dn(space.bx)} 0 0 ${dn(space.by)} ${dn(space.ax)} ${dn(space.ay)})">` +
    `<path d="${d}" fill="none" stroke="${color(p.color)}" stroke-width="${n(p.widthPx)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"${dash(p.dash)}${tag(series)}/></g>`
  )
}

/**
 * Each mark's category, from where it sits among the marks (the plot's categories are
 * evenly spaced): bars by the slot their centre falls in across the bars' extent
 * (horizontal bars: up it), points by the nearest of `count` evenly spaced places.
 */
function categories(centres: number[], count: number, slots: boolean, lo = 0, hi = 0): number[] {
  if (count <= 0 || !centres.length) return centres.map(() => count)
  const span = hi - lo
  return centres.map((c) => {
    if (!(span > 0)) return 0
    const k = (c - lo) / span
    const i = slots ? Math.floor(k * count) : Math.round(k * (count - 1))
    return Math.min(count - 1, Math.max(0, i))
  })
}

/** marks in their animation groups, in drawing order (a group per run of one category) */
function grouped(marks: { i: number; svg: string }[], style: string): string {
  let out = ''
  let open = -1
  for (const m of marks) {
    if (m.i !== open) {
      if (open >= 0) out += '</g>'
      out += `<g data-para-index="${m.i}" style="${style}">`
      open = m.i
    }
    out += m.svg
  }
  return open >= 0 ? out + '</g>' : out
}

function marker(
  m: ChartRenderNode['markers'][number],
  shape: ChartSvgOptions['marker'],
  series?: number,
): string {
  shape = (m.symbol ?? shape) as typeof shape
  const fill = color(m.color)
  const t = tag(series)
  if (m.symbol === 'triangle')
    return `<polygon points="${n(m.x)},${n(m.y - m.r)} ${n(m.x + m.r)},${n(m.y + m.r)} ${n(m.x - m.r)},${n(m.y + m.r)}" fill="${fill}"${t}/>`
  if (shape === 'square') {
    // the same area as the circle
    const h = m.r * 0.886
    return `<rect x="${n(m.x - h)}" y="${n(m.y - h)}" width="${n(2 * h)}" height="${n(2 * h)}" fill="${fill}"${t}/>`
  }
  if (shape === 'diamond') {
    const d = m.r * 1.25
    return `<polygon points="${n(m.x)},${n(m.y - d)} ${n(m.x + d)},${n(m.y)} ${n(m.x)},${n(m.y + d)} ${n(m.x - d)},${n(m.y)}" fill="${fill}"${t}/>`
  }
  return `<circle cx="${n(m.x)}" cy="${n(m.y)}" r="${n(m.r)}" fill="${fill}"${t}/>`
}

/**
 * The focus band (Chart focus): category 0's slot over the plot, hidden (opacity 0) until
 * an effect shows it and moves it by whole slots (`xp`, bars `yp`, % of its own box).
 * Columns: the bars' extent split by the categories, else the step between the points;
 * horizontal bars: a row, category 0 at the bottom.
 */
function band(node: ChartRenderNode, count: number, horizontal: boolean): string {
  // the plot: its rect, else what its axes and gridlines span, else the chart
  const lines = [...node.axisLines, ...node.gridLines]
  const span = (ends: number[]) => [Math.min(...ends), Math.max(...ends)] as const
  const [x0, x1] = span(lines.flatMap((l) => [l.x1, l.x2]))
  const [y0, y1] = span(lines.flatMap((l) => [l.y1, l.y2]))
  const plot =
    node.plotRect ??
    (lines.length && x1 > x0 && y1 > y0
      ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
      : { x: 0, y: 0, w: node.box.w, h: node.box.h })
  let x = plot.x
  let y = plot.y
  let w = plot.w
  let h = plot.h
  if (horizontal) {
    if (!node.bars.length) return ''
    const lo = Math.min(...node.bars.map((b) => b.y))
    const hi = Math.max(...node.bars.map((b) => b.y + b.h))
    h = (hi - lo) / count
    y = hi - h
  } else if (node.bars.length) {
    const lo = Math.min(...node.bars.map((b) => b.x))
    const hi = Math.max(...node.bars.map((b) => b.x + b.w))
    w = (hi - lo) / count
    x = lo
  } else {
    const xs = node.markers.length
      ? node.markers.map((m) => m.x)
      : node.polylines.flatMap((p) => p.points.filter((_, i) => i % 2 === 0))
    if (count < 2 || !xs.length) return ''
    w = (Math.max(...xs) - Math.min(...xs)) / (count - 1)
    x = Math.min(...xs) - w / 2
  }
  if (!(w > 0 && h > 0)) return ''
  const ink = color(node.labels[0]?.color, '#000000')
  return `<rect data-motion-part="band" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${ink}" fill-opacity="0.075" opacity="0" style="transform-box:fill-box"/>`
}

export function chartSvg(node: ChartRenderNode, options: ChartSvgOptions = {}): string {
  const radius = Math.min(0.5, Math.max(0, options.barRadius ?? 0))
  const { w, h } = node.box
  const out: string[] = []
  const cats = options.categories
  const parts = cats !== undefined
  // where a bar grows from (its baseline side) and a point pops from (its centre)
  const BAR = `transform-box:fill-box;transform-origin:${options.horizontal ? '0% 50%' : '50% 100%'}`
  const POINT = 'transform-box:fill-box;transform-origin:50% 50%'
  const rest: string[] = []
  const restGroup = () => {
    if (parts && rest.length) out.push(`<g data-para-index="${cats}">${rest.join('')}</g>`)
    else out.push(...rest)
    rest.length = 0
  }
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
  const focus = parts && options.band && cats > 0 ? band(node, cats, !!options.horizontal) : ''
  if (focus) rest.push(focus)
  for (const p of node.paths ?? [])
    rest.push(
      `<path d="${escapeXmlAttr(p.d)}" fill="${color(p.fill)}"` +
        (p.stroke ? ` stroke="${color(p.stroke)}" stroke-width="${n(p.strokeWidthPx ?? 1)}"` : '') +
        (p.dy ? ` transform="translate(0 ${n(p.dy)})"` : '') +
        '/>',
    )
  restGroup()
  const across = (b: { x: number; y: number; w: number; h: number }) =>
    options.horizontal ? -(b.y + b.h / 2) : b.x + b.w / 2
  const ends = node.bars.flatMap((b) =>
    options.horizontal ? [-b.y, -(b.y + b.h)] : [b.x, b.x + b.w],
  )
  const barCats = categories(
    node.bars.map(across),
    cats ?? 0,
    true,
    Math.min(...ends),
    Math.max(...ends),
  )
  const bars = node.bars.map((b, k) => {
    const r = radius * (options.horizontal ? b.h : b.w)
    return {
      i: barCats[k]!,
      svg: `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}"${r > 0 ? ` rx="${n(r)}"` : ''} fill="${fillOf(b.fill, b.color)}"${tag(options.series?.bars[k])}/>`,
    }
  })
  if (parts) out.push(grouped(bars, BAR))
  else out.push(...bars.map((b) => b.svg))
  for (const wd of node.wedges ?? []) rest.push(wedge(wd))
  node.polylines.forEach((p, k) => {
    const series = options.series?.polylines[k]
    const space = options.dataSpace?.[k]
    if (space) {
      rest.push(dataLine(p, space, series))
      return
    }
    const pts = []
    for (let i = 0; i + 1 < p.points.length; i += 2)
      pts.push(`${n(p.points[i]!)},${n(p.points[i + 1]!)}`)
    const el = p.closed ? 'polygon' : 'polyline'
    rest.push(
      `<${el} points="${pts.join(' ')}" fill="${p.closed ? color(p.fill) : 'none'}" stroke="${color(p.color)}" stroke-width="${n(p.widthPx)}" stroke-linejoin="round"${dash(p.dash)}${tag(series)}/>`,
    )
  })
  restGroup()
  const xs = node.markers.map((m) => m.x)
  const pointCats = options.polar
    ? xs.map(() => cats ?? 0)
    : categories(xs, cats ?? 0, false, Math.min(...xs), Math.max(...xs))
  const points = node.markers.map((m, k) => ({
    i: pointCats[k]!,
    svg: marker(m, options.marker, options.series?.markers[k]),
  }))
  if (parts) out.push(grouped(points, POINT))
  else out.push(...points.map((p) => p.svg))
  for (const l of node.axisLines)
    out.push(
      `<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" stroke="${color(l.color)}" stroke-width="${n(l.widthPx)}"/>`,
    )
  for (const s of node.swatches) {
    // a line series' key: a sample of its line and/or its marker (PowerPoint's legend)
    const cy = s.y + s.h / 2
    if (s.line)
      out.push(
        `<line x1="${n(s.x)}" y1="${n(cy)}" x2="${n(s.x + s.w)}" y2="${n(cy)}" stroke="${color(s.color)}" stroke-width="${n(s.line.widthPx)}"${dash(s.line.dash)}/>`,
      )
    if (s.marker) out.push(marker({ ...s.marker, x: s.x + s.w / 2, y: cy }, options.marker))
    if (!s.line && !s.marker)
      out.push(
        `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" fill="${color(s.color)}"/>`,
      )
  }
  for (const l of node.labels) {
    const family = l.fontFamily ? `${escapeXmlAttr(cssFamily(l.fontFamily))}, ` : ''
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
