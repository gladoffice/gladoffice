// SPDX-License-Identifier: Apache-2.0
// The canvas scrollbars' arithmetic (docs/spec/editors.md, Canvas scrollbars), one axis at a
// time. Positions are canvas (view) pixels; the view runs from 0 to `view`.

/** the scrollable area along one axis, in view pixels: it always holds the view (lo ≤ 0, hi ≥ view) */
export interface ScrollArea {
  lo: number
  hi: number
}

/** a thumb's place and length along its track, in track pixels */
export interface Thumb {
  at: number
  size: number
}

/** the shortest a thumb gets */
export const MIN_THUMB = 24

/** what a pan may be off by and still count as in view (sub-pixel rounding) */
const SLACK = 0.5

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * The area along one axis: the page (`start`, `length` on screen) with `margin` around it,
 * joined with the view; null while the page is wholly in view (no bar).
 */
export function scrollArea(
  view: number,
  start: number,
  length: number,
  margin: number,
): ScrollArea | null {
  if (start >= -SLACK && start + length <= view + SLACK) return null
  return { lo: Math.min(0, start - margin), hi: Math.max(view, start + length + margin) }
}

/** the view's share of the area at the view's place in it, on a track `track` px long */
export function thumb(view: number, area: ScrollArea, track: number, min = MIN_THUMB): Thumb {
  const length = area.hi - area.lo
  const size = Math.min(track, Math.max(min, (track * view) / length))
  const range = length - view
  return { at: range > 0 ? ((track - size) * (0 - area.lo)) / range : 0, size }
}

/** the page's shift that moves the view by `by` px through the area, kept inside it */
function shift(view: number, area: ScrollArea, by: number): number {
  const from = 0 - area.lo
  return from - clamp(from + by, 0, area.hi - area.lo - view)
}

/**
 * The page's shift (view px) for a thumb `size` px long dragged `delta` track px from where
 * it was pressed, the area taken as it was at the press.
 */
export function dragPan(
  view: number,
  area: ScrollArea,
  track: number,
  size: number,
  delta: number,
): number {
  const free = track - size
  if (free <= 0) return 0
  return shift(view, area, (delta * (area.hi - area.lo - view)) / free)
}

/** the page's shift for a click on the track before (-1) or after (1) the thumb: a view less a tenth */
export function pagePan(view: number, area: ScrollArea, dir: -1 | 1): number {
  return shift(view, area, dir * view * 0.9)
}
