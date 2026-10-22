// SPDX-License-Identifier: Apache-2.0
// Shape morph (docs/spec/motion.md, 2.5): the element's outline morphs from another shape
// (`from`: a shape id or path data in the 0–100 box) into its own. Both outlines are
// resampled to 96 points along their first subpath and the start is aligned, so any two
// shapes morph; the end is the element as drawn.
import { shapeGeometry } from '../../data/shapes'
import { absoluteCommands } from '../../utils/pathCommands'
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { round } from './kit-b2'

const POINTS = 96

/** the first subpath of `d` as a polyline (curves in 16 pieces) */
function polyline(d: string): [number, number][] {
  const out: [number, number][] = []
  let at: [number, number] = [0, 0]
  for (const c of absoluteCommands(d)) {
    if (c.op === 'M') {
      if (out.length) break
      at = [c.pts[0]!, c.pts[1]!]
      out.push(at)
    } else if (c.op === 'L') {
      at = [c.pts[0]!, c.pts[1]!]
      out.push(at)
    } else if (c.op === 'C' || c.op === 'Q') {
      const p = [at[0], at[1], ...c.pts]
      const cubic = c.op === 'C'
      for (let i = 1; i <= 16; i++) {
        const t = i / 16
        const u = 1 - t
        const w = cubic
          ? [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
          : [u * u, 2 * u * t, t * t]
        let x = 0
        let y = 0
        w.forEach((k, j) => {
          x += k * p[2 * j]!
          y += k * p[2 * j + 1]!
        })
        out.push([x, y])
      }
      at = out[out.length - 1]!
    }
  }
  return out
}

/** `n` points evenly spaced along the closed outline of `d` */
export function outlinePoints(d: string, n = POINTS): [number, number][] {
  const line = polyline(d)
  if (line.length < 2) return Array.from({ length: n }, () => [50, 50] as [number, number])
  const closed = [...line, line[0]!]
  const lengths = [0]
  for (let i = 1; i < closed.length; i++)
    lengths.push(
      lengths[i - 1]! +
        Math.hypot(closed[i]![0] - closed[i - 1]![0], closed[i]![1] - closed[i - 1]![1]),
    )
  const total = lengths.at(-1)! || 1
  const out: [number, number][] = []
  let j = 1
  for (let i = 0; i < n; i++) {
    const want = (total * i) / n
    while (j < closed.length - 1 && lengths[j]! < want) j++
    const span = lengths[j]! - lengths[j - 1]! || 1
    const k = (want - lengths[j - 1]!) / span
    const a = closed[j - 1]!
    const b = closed[j]!
    out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k])
  }
  return out
}

/** `from` turned and, if closer, reversed so that each point travels least to `to` */
export function aligned(from: [number, number][], to: [number, number][]): [number, number][] {
  let best = from
  let cost = Infinity
  for (const list of [from, [...from].reverse()])
    for (let s = 0; s < list.length; s++) {
      let c = 0
      for (let i = 0; i < list.length && c < cost; i++) {
        const p = list[(i + s) % list.length]!
        c += (p[0] - to[i]![0]) ** 2 + (p[1] - to[i]![1]) ** 2
      }
      if (c < cost) {
        cost = c
        best = list.map((_, i) => list[(i + s) % list.length]!)
      }
    }
  return best
}

export const shapeMorph: MotionEffect = {
  id: 'shape-morph',
  kind: 'entrance',
  duration: 900,
  easing: 'glide',
  params: { from: 'circle' },
  keyframes: () => [],
  // the outline (ShapeBody's `[data-shape-d]` path), from the source to the shape's own
  parts: ({ type, route, params, box }): Record<string, MotionKeyframe[]> => {
    if (type !== 'shape' || !route) return {}
    const from = String(params.from)
    const source = /^\s*[Mm]/.test(from)
      ? from
      : shapeGeometry({ shapeId: from, width: box.width, height: box.height }).d
    const to = outlinePoints(route)
    const start = aligned(outlinePoints(source), to)
    const flat = (pts: [number, number][]) => pts.flatMap(([x, y]) => [round(x), round(y)])
    return {
      outline: [
        { o: 0, pts: flat(start) },
        { o: 1, pts: flat(to) },
      ],
    }
  },
  reduced: 'final',
  pptx: null,
  video: 'exact',
}
