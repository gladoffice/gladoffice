// SPDX-License-Identifier: Apache-2.0
/**
 * An SVG library asset as native elements (docs/spec/svg-asset-library.md, 11): one group
 * named after the asset with its swatches and rig, a group per bone group in draw order
 * with its bone's pivot, and a freeform shape per SVG shape with its fill (a linear
 * gradient approximated in the shape's box), stroke, opacity and swatch references. Pure:
 * its own small reader of the asset format (sections 1–2), no DOM.
 */
import { swatchColor } from '@gladoffice/ui/swatches'
import type { Motion, PosedAsset } from '../rig/pose'
import type { AssetFrames } from '../types-asset'
import type {
  AssetBone,
  AssetRig,
  AssetSwatch,
  CanvasElement,
  GradientFill,
  GroupElement,
  ShapeElement,
  SwatchRefs,
} from '../types'
import { uid } from '../utils/id'
import { pixelScale } from '../utils/pixel-art'
import { absoluteCommands, commandsPath } from '../utils/pathCommands'

// ───────────────────────── the markup

interface Node {
  name: string
  attrs: Record<string, string>
  children: Node[]
  text: string
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
      : (ENTITIES[e] ?? whole),
  )

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w.:-]+)\s*>|<([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTR = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** The markup's root element; throws on markup it cannot read. */
function readXml(source: string): Node {
  const top: Node = { name: '', attrs: {}, children: [], text: '' }
  const stack = [top]
  for (const m of source.matchAll(TOKEN)) {
    const open = stack[stack.length - 1]!
    if (m[1] !== undefined) open.text += m[1]
    else if (m[2]) {
      if (stack.length < 2 || open.name !== m[2]) throw new Error(`</${m[2]}> does not match`)
      stack.pop()
    } else if (m[3]) {
      const attrs: Record<string, string> = {}
      for (const a of m[4]!.matchAll(ATTR)) attrs[a[1]!] = decode(a[2] ?? a[3] ?? '')
      const node: Node = { name: m[3], attrs, children: [], text: '' }
      open.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6] !== undefined && stack.length > 1) open.text += decode(m[6])
  }
  const root = top.children.find((n) => n.name === 'svg')
  if (stack.length > 1 || !root) throw new Error('The file is not an SVG drawing.')
  return root
}

/** the asset's metadata (section 2), as far as this and its motions read it */
export interface AssetMeta {
  id?: string
  name?: string
  rig?: string
  view?: string
  ground?: number | null
  poses?: PosedAsset['poses']
  /** a `parts` asset's ready motions (section 10, Own motions) */
  motions?: Record<string, Motion & { spin?: Record<string, number> }>
  swatches?: AssetSwatch[]
  bones?: Record<string, { parent?: string | null; pivot?: number[]; tip?: number[] }>
  /** a pixel asset's (section 15): its grid and, animated, its clips */
  pixel?: { grid?: number[]; frames?: AssetFrames }
}

// ───────────────────────── the standard rigs (tools/svg-assets/rigs): `bone:parent>next`

const RIGS: Record<string, string> = {
  'humanoid-v1':
    'hips:root>spine spine:hips>chest chest:spine>neck neck:chest>head head:neck upper-arm-*:chest>forearm-* forearm-*:upper-arm-*>hand-* hand-*:forearm-* thigh-*:hips>shin-* shin-*:thigh-*>foot-* foot-*:shin-*',
  'quadruped-v1':
    'body:root>neck neck:body>head head:neck jaw:head ear-*:head tail-1:body>tail-2 tail-2:tail-1 upper-front-*:body>lower-front-* lower-front-*:upper-front-*>paw-front-* paw-front-*:lower-front-* upper-hind-*:body>lower-hind-* lower-hind-*:upper-hind-*>paw-hind-* paw-hind-*:lower-hind-*',
}

/** a standard rig's bones: parent and next */
function rigTable(id: string): Map<string, { parent: string | null; next?: string }> {
  const out = new Map<string, { parent: string | null; next?: string }>([
    ['root', { parent: null }],
  ])
  for (const entry of (RIGS[id] ?? '').split(' ').filter(Boolean)) {
    const [, bone, parent, next] = /^([^:]+):([^>]+)(?:>(.+))?$/.exec(entry)!
    for (const side of bone!.includes('*') ? ['l', 'r'] : ['']) {
      const at = (s: string) => s.replace('*', side)
      out.set(at(bone!), { parent: at(parent!), ...(next ? { next: at(next) } : {}) })
    }
  }
  return out
}

// ───────────────────────── geometry

type Box = { x: number; y: number; w: number; h: number }
type Cmds = ReturnType<typeof absoluteCommands>

const num = (v: string | undefined, fallback = 0) => {
  const n = parseFloat(v ?? '')
  return Number.isFinite(n) ? n : fallback
}

/** an SVG shape's outline as path data in viewBox units, or null for anything else */
function outlineOf(n: Node): string | null {
  const a = n.attrs
  const g = (k: string) => num(a[k])
  const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
    rx > 0 && ry > 0
      ? `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`
      : null
  const points = () => (a.points ?? '').match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  switch (n.name) {
    case 'path':
      return a.d ?? null
    case 'circle':
      return ellipse(g('cx'), g('cy'), g('r'), g('r'))
    case 'ellipse':
      return ellipse(g('cx'), g('cy'), g('rx'), g('ry'))
    case 'line':
      return `M${g('x1')} ${g('y1')}L${g('x2')} ${g('y2')}`
    case 'polygon':
    case 'polyline': {
      const p = points()
      if (p.length < 4) return null
      return `M${p[0]} ${p[1]}L${p.slice(2).join(' ')}${n.name === 'polygon' ? 'Z' : ''}`
    }
    case 'rect': {
      const [x, y, w, h] = [g('x'), g('y'), g('width'), g('height')]
      if (w <= 0 || h <= 0) return null
      let rx = a.rx !== undefined ? g('rx') : g('ry')
      let ry = a.ry !== undefined ? g('ry') : rx
      rx = Math.min(Math.max(rx, 0), w / 2)
      ry = Math.min(Math.max(ry, 0), h / 2)
      if (!rx || !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      const arc = (dx: number, dy: number) => `A${rx} ${ry} 0 0 1 ${dx} ${dy}`
      return (
        `M${x + rx} ${y}H${x + w - rx}${arc(x + w, y + ry)}V${y + h - ry}${arc(x + w - rx, y + h)}` +
        `H${x + rx}${arc(x, y + h - ry)}V${y + ry}${arc(x + rx, y)}Z`
      )
    }
    default:
      return null
  }
}

/** the parameters in (0, 1) where a quadratic (3 values) or cubic (4) turns on one axis */
function turns(p: number[]): number[] {
  if (p.length === 3) {
    const d = p[0]! - 2 * p[1]! + p[2]!
    return d ? [(p[0]! - p[1]!) / d] : []
  }
  const [p0, p1, p2, p3] = p as [number, number, number, number]
  const a = p3 - 3 * p2 + 3 * p1 - p0
  const b = 2 * (p2 - 2 * p1 + p0)
  const c = p1 - p0
  if (Math.abs(a) < 1e-12) return b ? [-c / b] : []
  const disc = b * b - 4 * a * c
  if (disc < 0) return []
  const r = Math.sqrt(disc)
  return [(-b + r) / (2 * a), (-b - r) / (2 * a)]
}

/** a quadratic's or cubic's value at t */
function bezier(p: number[], t: number): number {
  const u = 1 - t
  if (p.length === 3) return u * u * p[0]! + 2 * u * t * p[1]! + t * t * p[2]!
  return u * u * u * p[0]! + 3 * u * u * t * p[1]! + 3 * u * t * t * p[2]! + t * t * t * p[3]!
}

/** the path's tight box (curves at their extremes), or null when it draws nothing */
function boundsOf(cmds: Cmds): Box | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  let cur: [number, number] = [0, 0]
  let start = cur
  for (const c of cmds) {
    if (c.op === 'Z') {
      cur = start
      continue
    }
    const end: [number, number] = [c.pts[c.pts.length - 2]!, c.pts[c.pts.length - 1]!]
    if (c.op === 'C' || c.op === 'Q') {
      const xs = [cur[0], ...c.pts.filter((_, i) => i % 2 === 0)]
      const ys = [cur[1], ...c.pts.filter((_, i) => i % 2 === 1)]
      for (const axis of [xs, ys])
        for (const t of turns(axis)) if (t > 0 && t < 1) add(bezier(xs, t), bezier(ys, t))
    }
    if (c.op === 'M') start = end
    add(...end)
    cur = end
  }
  return x0 <= x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r1 = (n: number) => Math.round(n * 10) / 10

// ───────────────────────── colour

const HEX = /^#([0-9a-f]{6})$/i

/** #rrggbb with an alpha below 1 as #rrggbbaa */
function withAlpha(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha))
  return a >= 0.999
    ? hex
    : `${hex}${Math.round(a * 255)
        .toString(16)
        .padStart(2, '0')}`
}

const channels = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16)
  const a = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a] as const
}

/** a colour between two #rrggbb(aa) colours */
function mix(a: string, b: string, k: number): string {
  const p = channels(a)
  const q = channels(b)
  const rgb = [0, 1, 2].map((i) =>
    Math.round(p[i]! + (q[i]! - p[i]!) * k)
      .toString(16)
      .padStart(2, '0'),
  )
  return withAlpha(`#${rgb.join('')}`, p[3] + (q[3] - p[3]) * k)
}

// ───────────────────────── paint

interface Gradient {
  x1: number
  y1: number
  x2: number
  y2: number
  stops: { offset: number; color: string; ref?: string }[]
}

interface Paint {
  fill: string
  stroke: string
  width: number
  cap?: string
  join?: string
  rule?: string
  fillOpacity: number
  strokeOpacity: number
  dash?: string
  opacity: number
  fillRef?: string
  strokeRef?: string
}

const PAINT: Paint = {
  fill: '#000000',
  stroke: 'none',
  width: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  opacity: 1,
}

interface Context {
  swatches: AssetSwatch[]
  gradients: Map<string, Gradient>
  /** page px per viewBox unit */
  scale: number
}

/** the reference that names `color`: the element's own when it does, else any that does (outline first) */
function refFor(ctx: Context, color: string, hint: string | undefined): string | undefined {
  const same = (ref: string) =>
    swatchColor(ctx.swatches, ref)?.toLowerCase() === color.toLowerCase()
  if (hint && same(hint)) return hint
  const refs = ctx.swatches.flatMap((s) => [
    s.id,
    ...Object.keys(s.tones ?? {}).map((t) => `${s.id}.${t}`),
  ])
  return refs.sort((a, b) => +b.startsWith('outline') - +a.startsWith('outline')).find(same) ?? hint
}

/** the paint an element draws with: its parent's, with what it sets itself */
function paintOf(ctx: Context, n: Node, parent: Paint): Paint {
  const a = n.attrs
  const p: Paint = { ...parent, opacity: parent.opacity * num(a.opacity, 1) }
  const ref = a['data-gladoffice-swatch']
  if (a.fill !== undefined) {
    p.fill = a.fill
    p.fillRef = HEX.test(a.fill) ? refFor(ctx, a.fill, ref) : undefined
  }
  if (a.stroke !== undefined) {
    p.stroke = a.stroke
    p.strokeRef = HEX.test(a.stroke) ? refFor(ctx, a.stroke, ref) : undefined
  }
  if (a['stroke-width'] !== undefined) p.width = num(a['stroke-width'], 1)
  if (a['stroke-linecap'] !== undefined) p.cap = a['stroke-linecap']
  if (a['stroke-linejoin'] !== undefined) p.join = a['stroke-linejoin']
  if (a['fill-rule'] !== undefined) p.rule = a['fill-rule']
  if (a['fill-opacity'] !== undefined) p.fillOpacity = num(a['fill-opacity'], 1)
  if (a['stroke-opacity'] !== undefined) p.strokeOpacity = num(a['stroke-opacity'], 1)
  if (a['stroke-dasharray'] !== undefined) p.dash = a['stroke-dasharray']
  return p
}

const gradientOf = (ctx: Context, paint: string) =>
  ctx.gradients.get(/^url\(#([^)]+)\)$/.exec(paint.trim())?.[1] ?? '')

/**
 * A userSpaceOnUse linear gradient as the artboard draws a shape's gradient (its stops along
 * a line through the box's centre, in the box's own fractions; utils/fills.ts): the angle
 * that keeps the gradient's bands parallel, each stop where it falls in the box, the stops
 * past the box's ends cut at them.
 */
function boxGradient(g: Gradient, box: Box, alpha: number): { fill: GradientFill; refs: string[] } {
  const w = box.w || 1
  const h = box.h || 1
  let ux = (g.x2 - g.x1) * w
  let uy = (g.y2 - g.y1) * h
  const len = Math.hypot(ux, uy) || 1
  ux /= len
  uy /= len
  const along = (x: number, y: number) =>
    ((x - box.x) / w - 0.5) * ux + ((y - box.y) / h - 0.5) * uy + 0.5
  const t1 = along(g.x1, g.y1)
  const t2 = along(g.x2, g.y2)
  const stops = g.stops
    .map((s) => ({
      t: t1 + s.offset * (t2 - t1),
      color: withAlpha(s.color.slice(0, 7), channels(s.color)[3] * alpha),
      ref: s.ref,
    }))
    .sort((a, b) => a.t - b.t)
  /** the colour and the nearest stop's reference at t */
  const at = (t: number) => {
    const i = stops.findIndex((s) => s.t >= t)
    if (i <= 0) return { ...stops[i === 0 ? 0 : stops.length - 1]!, t }
    const [a, b] = [stops[i - 1]!, stops[i]!]
    const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0
    return { t, color: mix(a.color, b.color, k), ref: (k < 0.5 ? a : b).ref }
  }
  const kept = stops.filter((s) => s.t >= 0 && s.t <= 1)
  const out = [
    ...(stops[0]!.t < 0 ? [at(0)] : []),
    ...kept,
    ...(stops[stops.length - 1]!.t > 1 ? [at(1)] : []),
  ]
  const angle = ((Math.atan2(ux, -uy) * 180) / Math.PI + 360) % 360
  return {
    fill: {
      type: 'linear',
      angle: r1(angle),
      stops: out.map((s) => ({
        offset: Math.round(Math.min(1, Math.max(0, s.t)) * 1000) / 1000,
        color: s.color,
      })),
    },
    refs: out.map((s) => s.ref ?? ''),
  }
}

// ───────────────────────── elements

/** one SVG shape as a freeform shape (page px from the viewBox origin), or null */
function shapeOf(ctx: Context, n: Node, paint: Paint): ShapeElement | null {
  const outline = outlineOf(n)
  if (!outline) return null
  const cmds = absoluteCommands(outline)
  const bounds = boundsOf(cmds)
  if (!bounds) return null
  const s = ctx.scale
  const stroked = paint.stroke !== 'none' && paint.width > 0
  // a straight line has no height (or width): the box is a stroke wide, the line in its middle
  const pad = Math.max(paint.width, 1)
  const box = { ...bounds }
  if (box.w < 1e-6) Object.assign(box, { x: box.x - pad / 2, w: pad })
  if (box.h < 1e-6) Object.assign(box, { y: box.y - pad / 2, h: pad })
  const mapped = cmds.map((c) => ({
    op: c.op,
    pts: c.pts.map((v, i) => (i % 2 ? ((v - box.y) / box.h) * 100 : ((v - box.x) / box.w) * 100)),
  }))
  const swatch: SwatchRefs = {}
  let fill: ShapeElement['fill'] = 'transparent'
  // a line is never filled
  const filled = n.name === 'line' ? 'none' : paint.fill
  const gradient = gradientOf(ctx, filled)
  if (gradient?.stops.length) {
    const g = boxGradient(gradient, box, paint.fillOpacity)
    fill = g.fill
    if (g.refs.some(Boolean)) swatch.stops = g.refs
  } else if (HEX.test(filled)) {
    fill = withAlpha(filled, paint.fillOpacity)
    if (paint.fillRef) swatch.fill = paint.fillRef
  }
  let stroke: Partial<ShapeElement> = {}
  if (stroked) {
    const g = gradientOf(ctx, paint.stroke)
    const color = g?.stops[0]?.color ?? (HEX.test(paint.stroke) ? paint.stroke : null)
    const ref = g ? g.stops[0]?.ref : paint.strokeRef
    if (color) {
      stroke = {
        stroke: withAlpha(color.slice(0, 7), channels(color)[3] * paint.strokeOpacity),
        strokeWidth: r2(paint.width * s),
        ...(paint.cap === 'round' || paint.cap === 'square' ? { strokeCap: paint.cap } : {}),
        ...(paint.join === 'round' || paint.join === 'bevel' ? { strokeJoin: paint.join } : {}),
        ...(paint.join === 'miter' ? { strokeJoin: 'miter' as const } : {}),
        ...(paint.dash && paint.dash !== 'none' ? { strokeStyle: 'dashed' as const } : {}),
      }
      if (ref) swatch.stroke = ref
    }
  }
  return {
    id: uid(),
    type: 'shape',
    shapeId: 'rect',
    path: commandsPath(mapped),
    ...(paint.rule === 'evenodd' ? { fillRule: 'evenodd' as const } : {}),
    x: r2(box.x * s),
    y: r2(box.y * s),
    width: r2(box.w * s),
    height: r2(box.h * s),
    rotation: 0,
    opacity: Math.round(paint.opacity * 1000) / 1000,
    fill,
    strokeWidth: 0,
    ...stroke,
    ...(Object.keys(swatch).length ? { swatch } : {}),
  }
}

/** a group of `children` (page px), boxed tight round them, its children made relative */
function groupOf(name: string, children: CanvasElement[]): GroupElement {
  const x = Math.min(...children.map((c) => c.x))
  const y = Math.min(...children.map((c) => c.y))
  const right = Math.max(...children.map((c) => c.x + c.width))
  const bottom = Math.max(...children.map((c) => c.y + c.height))
  for (const c of children) {
    c.x = r2(c.x - x)
    c.y = r2(c.y - y)
  }
  return {
    id: uid(),
    type: 'group',
    name,
    x: r2(x),
    y: r2(y),
    width: r2(right - x),
    height: r2(bottom - y),
    rotation: 0,
    opacity: 1,
    children,
  }
}

/** a point in viewBox units as % of a group's box (page px) */
const percentIn = (g: GroupElement, s: number, p: number[]): [number, number] => [
  r1(((p[0]! * s - g.x) / (g.width || 1)) * 100),
  r1(((p[1]! * s - g.y) / (g.height || 1)) * 100),
]

export interface NativeAsset {
  /** the asset group, its box in page px from the top-left of the drawing's viewBox */
  group: GroupElement
  /** the viewBox's size in page px */
  frame: { width: number; height: number }
  /** page px per viewBox unit */
  scale: number
  meta: AssetMeta
}

/**
 * The asset's elements at a size: `width` in page px for the viewBox's width, or the
 * viewBox fitted inside `box`. Throws on a file that is not a library asset.
 */
export function assetElements(
  svg: string,
  size: { width: number } | { box: { width: number; height: number } },
  name?: string,
): NativeAsset {
  const root = readXml(svg)
  const view = (root.attrs.viewBox ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const [vw, vh] = [view[2] ?? 0, view[3] ?? 0]
  if (!(vw > 0 && vh > 0)) throw new Error('The asset has no viewBox.')
  const asset = root.children
    .find((n) => n.name === 'metadata')
    ?.children.find((n) => n.name === 'gladoffice:asset')
  if (!asset) throw new Error('The file is not an SVG library asset.')
  const meta = JSON.parse(asset.text) as AssetMeta
  const swatches = (meta.swatches ?? []).map((s) => ({ ...s }))
  const fit = 'box' in size ? Math.min(size.box.width / vw, size.box.height / vh) : 0
  // a pixel asset at whole multiples of its grid (its viewBox): 4×, or the most a box takes
  const pixel = meta.pixel?.grid?.length === 2
  const scale = pixel
    ? pixelScale({ width: vw, height: vh }, 'box' in size ? size.box : undefined)
    : 'box' in size
      ? fit
      : size.width / vw
  const ctx: Context = { swatches, gradients: new Map(), scale }

  // gradients, by id
  for (const defs of root.children.filter((n) => n.name === 'defs'))
    for (const g of defs.children.filter((n) => n.name === 'linearGradient')) {
      const coord = (k: string, fallback: string, of: number) => {
        const v = g.attrs[k] ?? fallback
        return v.trim().endsWith('%') ? (parseFloat(v) / 100) * of : num(v)
      }
      ctx.gradients.set(g.attrs.id ?? '', {
        x1: coord('x1', '0%', vw),
        y1: coord('y1', '0%', vh),
        x2: coord('x2', '100%', vw),
        y2: coord('y2', '0%', vh),
        stops: g.children
          .filter((s) => s.name === 'stop')
          .map((s) => {
            const color = s.attrs['stop-color'] ?? '#000000'
            const off = s.attrs.offset ?? '0'
            const hex = HEX.test(color) ? color : '#000000'
            return {
              offset: Math.min(
                1,
                Math.max(0, off.trim().endsWith('%') ? parseFloat(off) / 100 : num(off)),
              ),
              color: withAlpha(hex, num(s.attrs['stop-opacity'], 1)),
              ref: refFor(ctx, hex, s.attrs['data-gladoffice-swatch']),
            }
          }),
      })
    }

  // the drawing, in document order: a part per bone group, other shapes as they are
  const parts: GroupElement[] = []
  const top: CanvasElement[] = []
  const shapesIn = (n: Node, paint: Paint, out: ShapeElement[]) => {
    for (const c of n.children) {
      const p = paintOf(ctx, c, paint)
      if (c.name === 'g') shapesIn(c, p, out)
      else {
        const shape = shapeOf(ctx, c, p)
        if (shape) out.push(shape)
      }
    }
  }
  for (const n of root.children) {
    if (n.name === 'metadata' || n.name === 'defs') continue
    // a frame group's opacity is its part's, not its shapes' (section 15)
    const skin = n.name === 'g' ? n.attrs['data-gladoffice-skin'] : undefined
    const { opacity: frameOpacity, ...own } = n.attrs
    const paint = paintOf(ctx, skin ? { ...n, attrs: own } : n, PAINT)
    const bone = n.name === 'g' ? n.attrs['data-gladoffice-bone'] : undefined
    const shapes: ShapeElement[] = []
    if (n.name === 'g') shapesIn(n, paint, shapes)
    else {
      const shape = shapeOf(ctx, n, paint)
      if (shape) shapes.push(shape)
    }
    if (!shapes.length) continue
    if (!bone) {
      top.push(...shapes)
      continue
    }
    const part = groupOf(skin ?? bone, shapes)
    if (skin) {
      part.assetFrame = skin
      part.opacity = num(frameOpacity, 1)
    }
    const pivot = meta.bones?.[bone]?.pivot
    if (pivot?.length === 2) part.pivot = percentIn(part, scale, pivot)
    parts.push(part)
    top.push(part)
  }
  if (!top.length) throw new Error('The asset draws nothing.')
  const group = groupOf(name ?? meta.name ?? 'Asset', top)
  // provenance (svg-asset-library.md, 13): the library id; the pack is the host's to add
  if (typeof meta.id === 'string' && meta.id) group.assetId = meta.id
  group.assetSwatches = swatches
  group.assetRig = rigOf(meta, group, scale)
  const frames = meta.pixel?.frames
  if (frames && parts.some((p) => p.assetFrame)) {
    group.assetFrames = { fps: frames.fps, clips: frames.clips }
    playFirstClip(parts, frames)
  }
  return { group, frame: { width: r2(vw * scale), height: r2(vh * scale) }, scale, meta }
}

/**
 * where slot `k` of `n` starts in a run: a millionth before k/n, so a frame sampled on the
 * slot's start (in floating point, a hair either side) is in that slot
 */
const slotStart = (k: number, n: number) => Math.max(0, Math.ceil((k / n) * 1e6 - 1) / 1e6)

/**
 * The first clip, looping, as a Custom motion step of hold opacity keyframes on each frame
 * group it names and on the first frame (section 15): each slot's frame at 1, the others at 0
 */
function playFirstClip(parts: GroupElement[], frames: AssetFrames) {
  const slots = Object.values(frames.clips)[0]?.filter((f) => typeof f === 'string') ?? []
  const fps = Math.min(30, Math.max(1, Number(frames.fps) || 8))
  if (!slots.length) return
  const duration = Math.round((slots.length * 1000) / fps)
  parts.forEach((part, i) => {
    if (!part.assetFrame || (i > 0 && !slots.includes(part.assetFrame))) return
    const kf: { offset: number; opacity: number; ease?: string }[] = []
    slots.forEach((frame, slot) => {
      const opacity = frame === part.assetFrame ? 1 : 0
      if (kf.at(-1)?.opacity !== opacity)
        kf.push({ offset: slotStart(slot, slots.length), opacity, ease: 'steps(1)' })
    })
    // the last slot held to the end of the run
    kf.push({ offset: 1, opacity: kf.at(-1)!.opacity })
    part.animations = [
      {
        effect: 'keyframes',
        duration,
        delay: 0,
        trigger: 'loop',
        order: 0,
        // held frames, exactly (motion/principles.md, Easings)
        ...(slots.length <= 99 ? { easing: `steps(${slots.length})` as const } : {}),
        params: { kf: JSON.stringify(kf) },
      },
    ]
  })
}

/** the asset's rig: every bone's parent, pivot and end, in % of the asset group's box */
function rigOf(meta: AssetMeta, group: GroupElement, scale: number): AssetRig {
  const id = meta.rig ?? 'none'
  const table = rigTable(id)
  const bones: Record<string, AssetBone> = {}
  for (const [bone, b] of Object.entries(meta.bones ?? {})) {
    if (b.pivot?.length !== 2) continue
    const known = table.get(bone)
    const next = known?.next ? meta.bones?.[known.next]?.pivot : undefined
    const end = next?.length === 2 ? next : b.tip?.length === 2 ? b.tip : undefined
    bones[bone] = {
      parent: known ? known.parent : (b.parent ?? null),
      pivot: percentIn(group, scale, b.pivot),
      ...(end ? { end: percentIn(group, scale, end) } : {}),
    }
  }
  return { id, bones }
}
