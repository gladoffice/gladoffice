// SPDX-License-Identifier: Apache-2.0
// Snapping of moves and resizes to other shapes and the artboard (docs/spec/svg-editor.md,
// Editing: Snapping). Pure: boxes in, offsets and guide lines out.
import type { BBox } from './geometry'

/** How close, in screen pixels, an edge or centre must come to snap. */
export const SNAP_PX = 6

/** A line to snap to: a position on one axis and the extent of its source across it. */
interface SnapTarget {
  value: number
  from: number
  to: number
}

/** `x` holds vertical lines (lefts, centres, rights), `y` horizontal ones. */
export interface SnapTargets {
  x: SnapTarget[]
  y: SnapTarget[]
}

/** A guide line: `axis: 'x'` is a vertical line at x = position, from y = from to y = to. */
export interface SnapGuide {
  axis: 'x' | 'y'
  position: number
  from: number
  to: number
}

const EPSILON = 1e-6

const xs = (box: BBox) => [box.x, box.x + box.width / 2, box.x + box.width]
const ys = (box: BBox) => [box.y, box.y + box.height / 2, box.y + box.height]

/** The edges and centres of the other shapes' boxes and of a `width` × `height` artboard. */
export function snapTargets(boxes: BBox[], width: number, height: number): SnapTargets {
  const all = [{ x: 0, y: 0, width, height }, ...boxes]
  return {
    x: all.flatMap((box) =>
      xs(box).map((value) => ({ value, from: box.y, to: box.y + box.height })),
    ),
    y: all.flatMap((box) =>
      ys(box).map((value) => ({ value, from: box.x, to: box.x + box.width })),
    ),
  }
}

/** The smallest shift that puts one of `values` on a target within `threshold`, or null. */
export function snapOffset(
  values: number[],
  targets: SnapTarget[],
  threshold: number,
): number | null {
  let best: number | null = null
  for (const value of values)
    for (const target of targets) {
      const offset = target.value - value
      if (Math.abs(offset) <= threshold && (best === null || Math.abs(offset) < Math.abs(best)))
        best = offset
    }
  return best
}

/** Snaps a moving box on each axis that is not turned off; returns the shift and guides. */
export function snapBox(
  box: BBox,
  targets: SnapTargets,
  threshold: number,
  axes: { x?: boolean; y?: boolean } = {},
): { dx: number; dy: number; guides: SnapGuide[] } {
  const dx = axes.x === false ? null : snapOffset(xs(box), targets.x, threshold)
  const dy = axes.y === false ? null : snapOffset(ys(box), targets.y, threshold)
  if (dx === null && dy === null) return { dx: 0, dy: 0, guides: [] }
  const moved = { ...box, x: box.x + (dx ?? 0), y: box.y + (dy ?? 0) }
  return {
    dx: dx ?? 0,
    dy: dy ?? 0,
    guides: snapGuides(moved, targets).filter((guide) =>
      guide.axis === 'x' ? dx !== null : dy !== null,
    ),
  }
}

/** A guide for each edge or centre of `box` that lies on a target, across both. */
export function snapGuides(box: BBox, targets: SnapTargets): SnapGuide[] {
  const guides: SnapGuide[] = []
  const add = (axis: 'x' | 'y', values: number[], list: SnapTarget[], from: number, to: number) => {
    for (const position of values) {
      const hits = list.filter((target) => Math.abs(target.value - position) < EPSILON)
      if (hits.length === 0) continue
      guides.push({
        axis,
        position,
        from: Math.min(from, ...hits.map((hit) => hit.from)),
        to: Math.max(to, ...hits.map((hit) => hit.to)),
      })
    }
  }
  add('x', xs(box), targets.x, box.y, box.y + box.height)
  add('y', ys(box), targets.y, box.x, box.x + box.width)
  return guides
}
