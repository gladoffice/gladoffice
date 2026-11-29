// SPDX-License-Identifier: Apache-2.0
/**
 * A road website's sections as its boards (docs/spec/fly-through.md, 2.5): where each stop's
 * rest ends on the scroll, and the transform that holds a section in the viewport at its plane.
 * Pure: the runtime measures, these place.
 */

/** a section as the runtime measures it, without the transform it lays on it */
export interface SectionBox {
  /** its top on the page (scroll px) */
  top: number
  /** its left in the viewport (px) */
  left: number
  /** its height in viewport px */
  height: number
  /** viewport px per layout px (a page scaled to the viewport's width; 1 when laid out by CSS) */
  scale: number
}

/**
 * The scroll at which each stop's rest ends: a section taller than the viewport rests while its
 * extra height scrolls past, never past the next stop's top or the end of the scroll
 */
export function restEnds(
  tops: readonly number[],
  heights: readonly number[],
  view: number,
  max: number,
): number[] {
  return tops.map((top, i) =>
    Math.max(top, Math.min(top + Math.max(0, heights[i]! - view), tops[i + 1] ?? max, max)),
  )
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`

/**
 * The CSS transform (origin 0 0) of a section at `scroll` whose stop is reached at `top` and
 * rests until `end`: held in the viewport (its top at the viewport's top, or where its rest has
 * scrolled it) and carrying `plane`, a frame-sized plane's transform about the viewport's middle
 */
export function boardTransform(
  box: SectionBox,
  top: number,
  end: number,
  scroll: number,
  frame: { width: number; height: number },
  plane: string,
): string {
  // the section's height scrolled past the viewport's top during its rest
  const rested = Math.min(Math.max(scroll - top, 0), end - top)
  const lift = scroll - box.top - rested
  const ox = frame.width / 2 - box.left
  const oy = rested + frame.height / 2
  const s = box.scale
  const body = `translate(${px(ox)}, ${px(lift + oy)}) ${plane} translate(${px(-ox)}, ${px(-oy)})`
  return s === 1 ? body : `scale(${1 / s}) ${body} scale(${s})`
}
