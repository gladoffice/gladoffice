// SPDX-License-Identifier: Apache-2.0
/**
 * Hand-drawn fills (docs/spec/editors/design-formatting.md, Hand-drawn fills and the two-pass
 * outline): a shape's outline in its px and its `fillSketch` → filled pieces painted in the
 * fill colour, as the drawn lines are (drawn.ts), so the canvas, the SVG export and the
 * PowerPoint export draw the same. Pure, no DOM.
 *
 * The outline is turned by −angle and cut by rows `gap` apart (nonzero or even-odd); each
 * inside stretch becomes a stroke (a ribbon with round ends) that wobbles by `roughness`;
 * cross-hatch adds the rows turned a quarter, zigzag joins the rows' ends into legs, dots sit
 * on the rows. Each stroke, leg or dot is one piece, so no piece crosses itself.
 */
import type { Fill, ShapeElement, SketchFill } from '../types'
import { SKETCH_DEFAULTS, SKETCH_FILL_STYLES, SKETCH_INK, SKETCH_RANGES } from '../types-sketch'
import { drawnSvg } from './drawn'
import type { DrawnGeometry } from './drawnKinds'
import { finish } from './drawnOutput'
import { flatten, hashId, makeRun, prng, ribbon } from './drawnPath'
import { scalePath } from './pathCommands'
import { formatColor, parseColor } from '@gladoffice/ui/color'

type Sketched = Pick<ShapeElement, 'id' | 'width' | 'height' | 'fill' | 'fillSketch'>

/** a shape's hand-drawn fill from its outline (shapeGeometry, 0–100 box), in its px; null: none */
export function shapeSketch(
  el: Sketched,
  geometry: { d: string; fillRule?: string },
): { geometry: DrawnGeometry; color: string } | null {
  const color = el.fillSketch ? sketchColor(el.fill) : null
  if (!el.fillSketch || !color) return null
  const g = sketchFillGeometry({
    id: el.id,
    d: scalePath(geometry.d, el.width / 100, el.height / 100),
    fill: el.fillSketch,
    evenOdd: geometry.fillRule === 'evenodd',
  })
  return { geometry: g, color }
}

/** the same as SVG markup in the shape's px (safe for `{@html}`); '' when it draws nothing */
export function sketchFillSvg(el: Sketched, geometry: { d: string; fillRule?: string }): string {
  const s = shapeSketch(el, geometry)
  return s ? drawnSvg(s.geometry, s.color) : ''
}

interface SketchInput {
  /** the element id: the seed */
  id: string
  /** the filled outline in the element's px */
  d: string
  fill: SketchFill
  /** the outline's even-odd rule (`fillRule: 'evenodd'`); else nonzero */
  evenOdd?: boolean
}

/** at most this many rows, dots and strokes: a smaller gap widens to fit */
const MAX_ROWS = 1000
const MAX_DOTS = 20000
/** at most this many strokes or legs in a fill, a cross-hatch's two sets together */
const MAX_STROKES = 4000

const clampTo = (v: unknown, d: number, [lo, hi]: readonly [number, number]) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d

/** the fill's parameters, defaults filled in and clamped */
export function sketchParams(f: SketchFill): Required<SketchFill> {
  return {
    style: (SKETCH_FILL_STYLES as readonly string[]).includes(f.style) ? f.style : 'hachure',
    angle:
      typeof f.angle === 'number' && Number.isFinite(f.angle) ? f.angle : SKETCH_DEFAULTS.angle,
    gap: clampTo(f.gap, SKETCH_DEFAULTS.gap, SKETCH_RANGES.gap),
    width: clampTo(f.width, SKETCH_DEFAULTS.width, SKETCH_RANGES.width),
    roughness: clampTo(f.roughness, SKETCH_DEFAULTS.roughness, SKETCH_RANGES.roughness),
  }
}

/**
 * the colour a hand-drawn fill draws in: the solid fill, a gradient's first stop; none: null.
 * A CSS colour comes back as `#rrggbb` or `#rrggbbaa`, so every renderer and the PowerPoint
 * export (hex only) read the same ink.
 */
export function sketchColor(fill: Fill): string | null {
  const c = typeof fill === 'string' ? fill : fill.stops[0]?.color
  if (!c || /^(transparent|none)$/i.test(c.trim())) return null
  const parsed = parseColor(c)
  return parsed ? formatColor(parsed) : c
}

/**
 * the fill a shape takes when its hand-drawn fill is turned on, so it draws: its colour, a
 * gradient's first stop, or SKETCH_INK when that shows nothing (each shape its own)
 */
export function sketchInk(fill: Fill): string {
  const c = typeof fill === 'string' ? fill : fill.stops[0]?.color
  return c && (parseColor(c)?.a ?? 0) > 0 ? c : SKETCH_INK
}

/** the latest geometry of each element (the last 500 elements) */
const CACHE_SIZE = 500
const cache = new Map<string, { key: string; g: DrawnGeometry }>()

export function clearSketchCache(): void {
  cache.clear()
}

/**
 * The fill's geometry, cached per element: only its latest (a slider drag replaces it
 * rather than keeping a drawing per value), for the last 500 elements.
 */
export function sketchFillGeometry(input: SketchInput): DrawnGeometry {
  const p = sketchParams(input.fill)
  const key = JSON.stringify([input.d, !!input.evenOdd, p])
  const hit = cache.get(input.id)
  cache.delete(input.id)
  if (hit?.key === key) {
    cache.set(input.id, hit)
    return hit.g
  }
  const { pieces, paths, points } = finish(generate(input, p))
  const g: DrawnGeometry = {
    layers: [{ tone: 'body', alpha: 1, pieces, paths }],
    opacity: 1,
    points,
  }
  cache.set(input.id, { key, g })
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return g
}

/** an edge of the outline, turned into the rows' frame */
type Edge = [number, number, number, number]

interface Frame {
  edges: Edge[]
  x0: number
  x1: number
  y0: number
  y1: number
  /** a point of the frame back in the element's px */
  back: (x: number, y: number) => [number, number]
}

/** the outline turned so the rows run along x (every subpath closed, as a fill closes it) */
function frame(d: string, deg: number): Frame | null {
  const a = (deg * Math.PI) / 180
  const [c, s] = [Math.cos(a), Math.sin(a)]
  const polys = flatten(d).filter((poly) => poly.x.length > 2)
  if (!polys.length) return null
  let [cx, cy, n] = [0, 0, 0]
  for (const poly of polys)
    for (let i = 0; i < poly.x.length; i++) {
      cx += poly.x[i]!
      cy += poly.y[i]!
      n++
    }
  cx /= n
  cy /= n
  const edges: Edge[] = []
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const poly of polys) {
    const m = poly.x.length
    const xs: number[] = []
    const ys: number[] = []
    for (let i = 0; i < m; i++) {
      const [dx, dy] = [poly.x[i]! - cx, poly.y[i]! - cy]
      const x = dx * c + dy * s
      const y = -dx * s + dy * c
      xs.push(x)
      ys.push(y)
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m
      edges.push([xs[i]!, ys[i]!, xs[j]!, ys[j]!])
    }
  }
  return { edges, x0, x1, y0, y1, back: (x, y) => [cx + x * c - y * s, cy + x * s + y * c] }
}

/** the rows' heights: `gap` apart, centred; one through the middle of a thin shape */
function rowsOf(f: Frame, gap: number): number[] {
  const h = f.y1 - f.y0
  const step = Math.max(gap, h / MAX_ROWS)
  const n = Math.floor(h / step)
  if (n < 1) return [f.y0 + h / 2]
  const first = f.y0 + (h - (n - 1) * step) / 2
  return Array.from({ length: n }, (_, k) => first + k * step)
}

/** the inside stretches of the row at `y`, left to right */
function stretches(f: Frame, y: number, evenOdd: boolean): [number, number][] {
  const hits: [number, number][] = []
  for (const [ax, ay, bx, by] of f.edges)
    if (ay <= y !== by <= y) hits.push([ax + ((y - ay) * (bx - ax)) / (by - ay), by > ay ? 1 : -1])
  hits.sort((p, q) => p[0] - q[0])
  const out: [number, number][] = []
  let wind = 0
  let start = 0
  const inside = (w: number) => (evenOdd ? (w & 1) === 1 : w !== 0)
  for (const [x, dir] of hits) {
    const was = inside(wind)
    wind += dir
    const is = inside(wind)
    if (!was && is) start = x
    else if (was && !is && x > start) out.push([start, x])
  }
  return out
}

interface Pen {
  f: Frame
  w: number
  r: number
  gap: number
  rand: () => number
  out: number[][][]
}

/** a stroke from (ax, ay) to (bx, by) in the frame, its ends moved and its middle bowed by roughness */
function stroke(pen: Pen, ax: number, ay: number, bx: number, by: number, ends = true): void {
  const { w, r, gap, rand } = pen
  const len0 = Math.hypot(bx - ax, by - ay)
  if (!(len0 > 0)) return
  const [ux, uy] = [(bx - ax) / len0, (by - ay) / len0]
  const [nx, ny] = [-uy, ux]
  // the same draws whatever the roughness, so a change of roughness keeps the rest
  const along0 = (rand() * 2 - 1) * 0.25 * r * gap
  const along1 = (rand() * 2 - 1) * 0.25 * r * gap
  const across0 = (rand() * 2 - 1) * 0.15 * r * gap
  const across1 = (rand() * 2 - 1) * 0.15 * r * gap
  const bowDraw = rand() * 2 - 1
  const [sx, sy] = ends
    ? [ax + ux * along0 + nx * across0, ay + uy * along0 + ny * across0]
    : [ax, ay]
  const [ex, ey] = ends
    ? [bx + ux * along1 + nx * across1, by + uy * along1 + ny * across1]
    : [bx, by]
  const len = Math.hypot(ex - sx, ey - sy)
  if (!(len > 0)) return
  const bow = bowDraw * r * Math.min(0.4 * gap, 1 + 0.02 * len)
  const m = Math.min(24, Math.max(2, Math.ceil(len / 16)))
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i <= m; i++) {
    const t = i / m
    const off = bow * Math.sin(Math.PI * t)
    const [x, y] = pen.f.back(sx + (ex - sx) * t + nx * off, sy + (ey - sy) * t + ny * off)
    xs.push(x)
    ys.push(y)
  }
  const run = makeRun(xs, ys, false)
  const half = xs.map(() => w / 2)
  pen.out.push(ribbon(run, half, half, 'round', 'round'))
}

/** a row's stretches longer than the width, each shortened by half the width at each end */
const strokesOf = (f: Frame, y: number, w: number, evenOdd: boolean): [number, number][] =>
  stretches(f, y, evenOdd)
    .filter(([a, b]) => b - a > w)
    .map(([a, b]): [number, number] => [a + w / 2, b - w / 2])

/** whether the segment from (ax, ay) to (bx, by) crosses an edge of the outline or a corner */
function crossesOutline(f: Frame, ax: number, ay: number, bx: number, by: number): boolean {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  for (const [cx, cy, dx, dy] of f.edges) {
    const c = side(ax, ay, bx, by, cx, cy)
    if (
      c === 0
        ? // a corner strictly between the ends: the leg may run on through a hole from there
          (cx - ax) * (bx - ax) + (cy - ay) * (by - ay) > 0 &&
          (cx - bx) * (ax - bx) + (cy - by) * (ay - by) > 0
        : c * side(ax, ay, bx, by, dx, dy) < 0 &&
          side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0
    )
      return true
  }
  return false
}

function hachure(input: SketchInput, p: Required<SketchFill>, deg: number, seed: number) {
  const out: number[][][] = []
  const f = frame(input.d, deg)
  if (!f) return out
  const pen: Pen = { f, w: p.width, r: p.roughness, gap: p.gap, rand: prng(seed), out }
  for (const y of rowsOf(f, p.gap))
    for (const [a, b] of strokesOf(f, y, p.width, !!input.evenOdd)) stroke(pen, a, y, b, y)
  return out
}

function zigzag(input: SketchInput, p: Required<SketchFill>, seed: number): number[][][] {
  const out: number[][][] = []
  const f = frame(input.d, p.angle)
  if (!f) return out
  const rand = prng(seed)
  const pen: Pen = { f, w: p.width, r: p.roughness, gap: p.gap, rand, out }
  // chain each row's stretch to the next row's stretch that overlaps it, when the leg
  // between their turning points stays inside (it would cross a hole the rows missed)
  const chains: { y: number; a: number; b: number }[][] = []
  let open: { chain: (typeof chains)[number]; a: number; b: number }[] = []
  const turn = (s: { y: number; a: number; b: number }, k: number) => (k % 2 ? s.b : s.a)
  for (const y of rowsOf(f, p.gap)) {
    const next: typeof open = []
    for (const [a, b] of strokesOf(f, y, p.width, !!input.evenOdd)) {
      const i = open.findIndex(({ chain: c, a: oa, b: ob }) => {
        if (!(oa < b && ob > a)) return false
        const last = c[c.length - 1]!
        const k = c.length - 1
        return !crossesOutline(f, turn(last, k), last.y, turn({ y, a, b }, k + 1), y)
      })
      const chain = i >= 0 ? open.splice(i, 1)[0]!.chain : []
      if (i < 0) chains.push(chain)
      chain.push({ y, a, b })
      next.push({ chain, a, b })
    }
    open = next
  }
  for (const chain of chains) {
    if (chain.length === 1) {
      stroke(pen, chain[0]!.a, chain[0]!.y, chain[0]!.b, chain[0]!.y)
      continue
    }
    // the turning points: the left end of even rows, the right end of odd ones, each moved once
    const j = 0.15 * p.roughness * p.gap
    const pts = chain.map((s, k) => [turn(s, k) + (rand() * 2 - 1) * j, s.y + (rand() * 2 - 1) * j])
    for (let k = 0; k + 1 < pts.length; k++)
      stroke(pen, pts[k]![0]!, pts[k]![1]!, pts[k + 1]![0]!, pts[k + 1]![1]!, false)
  }
  return out
}

function dots(input: SketchInput, p: Required<SketchFill>, seed: number): number[][][] {
  const out: number[][][] = []
  const f = frame(input.d, p.angle)
  if (!f) return out
  const rand = prng(seed)
  // the grid's places, rows × columns, counted before any dot is drawn: a smaller gap
  // widens to fit, so a thin, very wide shape gets no more dots than a square one
  const area = (f.x1 - f.x0) * (f.y1 - f.y0)
  let gap = Math.max(p.gap, Math.sqrt(area / MAX_DOTS))
  for (let k = 0; k < 40; k++) {
    const n = rowsOf(f, gap).length * (Math.floor((f.x1 - f.x0) / gap) + 1)
    if (n <= MAX_DOTS) break
    gap *= Math.sqrt(n / MAX_DOTS) * 1.01
  }
  const j = 0.15 * p.roughness * gap
  const sides = 12
  rowsOf(f, gap).forEach((y, k) => {
    const inside = stretches(f, y, !!input.evenOdd)
    for (let x = f.x0 + gap / 2 + (k % 2 ? gap / 2 : 0); x <= f.x1; x += gap) {
      if (!inside.some(([a, b]) => x >= a && x <= b)) continue
      const [cx, cy] = [x + (rand() * 2 - 1) * j, y + (rand() * 2 - 1) * j]
      const radius = p.width * (1 + 0.15 * p.roughness * (rand() * 2 - 1))
      const turn = rand() * Math.PI * 2
      const ring: number[] = []
      for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * Math.PI * 2
        const rr = radius * (1 + 0.06 * p.roughness * (rand() * 2 - 1))
        ring.push(...f.back(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr))
      }
      out.push([ring])
    }
  })
  return out
}

/**
 * The gap widened until the strokes at these angles, counted before any is drawn, fit
 * MAX_STROKES together: rows go as 1 / gap, so each try scales the gap by the overshoot.
 */
function fittedGap(input: SketchInput, p: Required<SketchFill>, angles: number[]): number {
  const frames = angles.map((a) => frame(input.d, a)).filter((f): f is Frame => !!f)
  let gap = p.gap
  for (let k = 0; k < 12; k++) {
    let n = 0
    for (const f of frames)
      for (const y of rowsOf(f, gap)) n += strokesOf(f, y, p.width, !!input.evenOdd).length
    if (n <= MAX_STROKES) return gap
    gap *= (n / MAX_STROKES) * 1.05
  }
  return gap
}

function generate(input: SketchInput, fill: Required<SketchFill>): number[][][] {
  const seed = hashId(`${input.id}:fill`)
  const angles = fill.style === 'cross-hatch' ? [fill.angle, fill.angle + 90] : [fill.angle]
  const p = fill.style === 'dots' ? fill : { ...fill, gap: fittedGap(input, fill, angles) }
  switch (p.style) {
    case 'cross-hatch':
      return [
        ...hachure(input, p, p.angle, seed),
        ...hachure(input, p, p.angle + 90, (seed + 1) >>> 0),
      ]
    case 'zigzag':
      return zigzag(input, p, seed)
    case 'dots':
      return dots(input, p, seed)
    default:
      return hachure(input, p, p.angle, seed)
  }
}
