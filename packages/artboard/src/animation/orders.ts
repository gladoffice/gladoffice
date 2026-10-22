// SPDX-License-Identifier: Apache-2.0
// Orders (docs/spec/motion.md, 2.2): `grid-ripple` gives the items of a collection or grid
// their delays by grid distance from an origin, so a grid builds as a wave.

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
