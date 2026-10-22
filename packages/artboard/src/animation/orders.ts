// SPDX-License-Identifier: Apache-2.0
// Orders (docs/spec/motion.md, 2.2 and 9.13): the items of a collection or grid get their
// delays by their distance from an origin: `grid-ripple` by grid steps, so a grid builds as
// a wave; `radial-stagger` by straight distance from a seed point, with a seeded jitter, so
// a cluster builds outwards from where the eye starts.
import { mulberry32 } from './random'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface RippleOptions {
  /** where the wave starts: the reading start (top left; top right right to left), the centre, or the far corner */
  from?: 'start' | 'centre' | 'end'
  /** ms a step of grid distance */
  step?: number
  /** a right-to-left page reads from the top right */
  rtl?: boolean
}

/** each value's row (or column): centres closer than `gap` share one */
function bands(centres: number[], gap: number): number[] {
  const sorted = [...new Set(centres)].sort((a, b) => a - b)
  const starts: number[] = []
  for (const c of sorted) if (!starts.length || c - starts.at(-1)! > gap) starts.push(c)
  return centres.map((c) => starts.filter((s) => s <= c + 1e-9).length - 1)
}

/**
 * Each item's delay (ms from the first) by its grid distance from the origin: rows and
 * columns from the items' centres; from the start or the end, rows plus columns (a
 * diagonal wave); from the centre, rings.
 */
export function gridRipple(boxes: readonly Box[], opts: RippleOptions = {}): number[] {
  if (!boxes.length) return []
  const step = opts.step ?? 80
  const gap = Math.min(...boxes.map((b) => Math.min(b.width, b.height))) / 2
  const rows = bands(
    boxes.map((b) => b.y + b.height / 2),
    gap,
  )
  const cols = bands(
    boxes.map((b) => b.x + b.width / 2),
    gap,
  )
  const lastRow = Math.max(...rows)
  const lastCol = Math.max(...cols)
  return boxes.map((_, i) => {
    const r = rows[i]!
    const c = opts.rtl ? lastCol - cols[i]! : cols[i]!
    if (opts.from === 'centre')
      // the middle row or column of an even count is two: both are the centre
      return step * Math.floor(Math.max(Math.abs(r - lastRow / 2), Math.abs(c - lastCol / 2)))
    if (opts.from === 'end') return step * (lastRow - r + lastCol - c)
    return step * (r + c)
  })
}

/** a named seed point of a box, or a point in % of it ("30,70") */
export type Origin =
  | 'centre'
  | 'start'
  | 'end'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'

const ORIGINS: Record<string, [number, number]> = {
  centre: [50, 50],
  'top-left': [0, 0],
  'top-right': [100, 0],
  'bottom-left': [0, 100],
  'bottom-right': [100, 100],
  top: [50, 0],
  bottom: [50, 100],
  left: [0, 50],
  right: [100, 50],
}

export interface RadialOptions {
  /**
   * The seed point: a named point of the items' bounds (`start`: the reading start, top
   * left, top right right to left; `end` the opposite corner), "x,y" in % of the bounds,
   * or a point in px (an element's centre)
   */
  origin?: Origin | string | { x: number; y: number }
  /** ms from the nearest item to the farthest (the wave's whole spread) */
  spread?: number
  /** ms of seeded jitter, either way, on each item (never before the first) */
  jitter?: number
  /** the jitter's seed */
  seed?: number
  rtl?: boolean
}

/** the seed point of `origin` in the items' bounds, in px */
export function originPoint(boxes: readonly Box[], origin: RadialOptions['origin'], rtl = false) {
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.width))
  const y1 = Math.max(...boxes.map((b) => b.y + b.height))
  if (origin && typeof origin === 'object') return origin
  const named =
    origin === 'start'
      ? rtl
        ? 'top-right'
        : 'top-left'
      : origin === 'end'
        ? rtl
          ? 'bottom-left'
          : 'bottom-right'
        : (origin ?? 'centre')
  const pct = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(named)
  const [px, py] = pct ? [Number(pct[1]), Number(pct[2])] : (ORIGINS[named] ?? ORIGINS.centre!)
  return { x: x0 + ((x1 - x0) * px) / 100, y: y0 + ((y1 - y0) * py) / 100 }
}

/**
 * Each item's delay (ms from the first) by the straight distance of its centre from the
 * seed point, scaled so the farthest item starts `spread` ms after the nearest, plus a
 * seeded jitter (radial-stagger, docs/spec/motion.md, 9.13). Equal distances, equal delays.
 */
export function radialStagger(boxes: readonly Box[], opts: RadialOptions = {}): number[] {
  if (!boxes.length) return []
  const at = originPoint(boxes, opts.origin, opts.rtl)
  const d = boxes.map((b) => Math.hypot(b.x + b.width / 2 - at.x, b.y + b.height / 2 - at.y))
  const near = Math.min(...d)
  const far = Math.max(...d)
  const spread = opts.spread ?? 600
  const jitter = opts.jitter ?? 0
  const rand = mulberry32(opts.seed ?? 0)
  const raw = d.map((v) => {
    const base = far > near ? (spread * (v - near)) / (far - near) : 0
    return base + (jitter ? (rand() * 2 - 1) * jitter : 0)
  })
  const first = Math.min(...raw)
  return raw.map((v) => Math.round(v - first))
}

/**
 * Delays from the first as an effect's delays (each after the previous step's start), in
 * play order: the items' indexes and their delays.
 */
export function chained(offsets: readonly number[]): { index: number; delay: number }[] {
  const order = offsets
    .map((t, index) => ({ t, index }))
    .sort((a, b) => a.t - b.t || a.index - b.index)
  return order.map(({ t, index }, k) => ({ index, delay: k ? t - order[k - 1]!.t : t }))
}

/**
 * `build-up`'s order for separate elements (docs/spec/motion.md, 9.12): each box's delay
 * (ms from the first) by its course, bands by bottom edges (closer than half the smallest
 * height share one), the lowest first, `step` apart.
 */
export function courses(boxes: readonly Box[], step = 120): number[] {
  if (!boxes.length) return []
  const gap = Math.min(...boxes.map((b) => b.height)) / 2
  const order = boxes
    .map((b, i) => ({ bottom: b.y + b.height, i }))
    .sort((a, b) => b.bottom - a.bottom)
  const out: number[] = new Array(boxes.length).fill(0)
  let band = -1
  let low = Infinity
  for (const { bottom, i } of order) {
    if (band < 0 || low - bottom > gap) {
      band++
      low = bottom
    }
    out[i] = band * step
  }
  return out
}
