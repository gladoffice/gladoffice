// SPDX-License-Identifier: Apache-2.0
// Polygons on the page for the checkers (docs/spec/agent-editors.md, Design critic, and
// motion/checker.md, Framing): clipping, areas, turns, and the outline of what an element's
// clip leaves visible (video-gaps item 16, 2026-11-18).
import type { MotionFrame } from '../animation/frame'
import { keyframesAt, parseKeyframes } from '../animation/effects/keyframes'
import { clipOf } from '../export/video/scene'
import type { CanvasElement } from '../types'

/** a point on the page */
export type Pt = [number, number]
/** [x, y, width, height] */
type Box = [number, number, number, number]

/** a box's corners as a polygon */
export const corners = (b: Box): Pt[] => [
  [b[0], b[1]],
  [b[0] + b[2], b[1]],
  [b[0] + b[2], b[1] + b[3]],
  [b[0], b[1] + b[3]],
]

/** points every `step` px along a polyline */
export function sampled(points: Pt[], step = 2): Pt[] {
  const out: Pt[] = []
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!
    const [x1, y1] = points[i]!
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step))
    for (let k = 0; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n])
  }
  return out
}

/** points turned by `deg` about a centre */
export function turned(points: Pt[], deg: number, cx: number, cy: number): Pt[] {
  if (!deg) return points
  const a = (deg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return points.map(([x, y]) => [
    cx + (x - cx) * cos - (y - cy) * sin,
    cy + (x - cx) * sin + (y - cy) * cos,
  ])
}

/** a polygon clipped to a box (Sutherland-Hodgman) */
export function clipPoly(poly: Pt[], b: Box): Pt[] {
  const edges: [(p: Pt) => number, (p: Pt, q: Pt) => Pt][] = [
    [(p) => p[0] - b[0], (p, q) => [b[0], p[1] + ((q[1] - p[1]) * (b[0] - p[0])) / (q[0] - p[0])]],
    [
      (p) => b[0] + b[2] - p[0],
      (p, q) => [b[0] + b[2], p[1] + ((q[1] - p[1]) * (b[0] + b[2] - p[0])) / (q[0] - p[0])],
    ],
    [(p) => p[1] - b[1], (p, q) => [p[0] + ((q[0] - p[0]) * (b[1] - p[1])) / (q[1] - p[1]), b[1]]],
    [
      (p) => b[1] + b[3] - p[1],
      (p, q) => [p[0] + ((q[0] - p[0]) * (b[1] + b[3] - p[1])) / (q[1] - p[1]), b[1] + b[3]],
    ],
  ]
  let out = poly
  for (const [inside, cross] of edges) {
    const src = out
    out = []
    for (let i = 0; i < src.length; i++) {
      const p = src[i]!
      const q = src[(i + 1) % src.length]!
      if (inside(p) >= 0) out.push(p)
      if (inside(p) >= 0 !== inside(q) >= 0) out.push(cross(p, q))
    }
    if (!out.length) return out
  }
  return out
}

export const polyArea = (p: Pt[]) =>
  Math.abs(
    p.reduce((sum, a, i) => {
      const b = p[(i + 1) % p.length]!
      return sum + a[0] * b[1] - b[0] * a[1]
    }, 0),
  ) / 2

export const polyBox = (p: Pt[]): Box => {
  const xs = p.map((q) => q[0])
  const ys = p.map((q) => q[1])
  return [
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  ]
}

/** every corner of a box inside a convex polygon */
export function polyHolds(poly: Pt[], b: Box): boolean {
  return corners(b).every((pt) => {
    let sign = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!
      const c = poly[(i + 1) % poly.length]!
      const cross = (c[0] - a[0]) * (pt[1] - a[1]) - (c[1] - a[1]) * (pt[0] - a[0])
      if (Math.abs(cross) < 1e-6) continue
      if (sign && Math.sign(cross) !== sign) return false
      sign = Math.sign(cross)
    }
    return true
  })
}

/** a point inside a polygon (even-odd), or on its edge give or take `slack` px */
export function polyHas(poly: Pt[], p: Pt, slack = 0.5): boolean {
  let inside = false
  for (let k = 0, m = poly.length - 1; k < poly.length; m = k++) {
    const [xk, yk] = poly[k]!
    const [xm, ym] = poly[m]!
    if (yk > p[1] !== ym > p[1] && p[0] < ((xm - xk) * (p[1] - yk)) / (ym - yk) + xk)
      inside = !inside
  }
  if (inside || !slack) return inside
  return polyArea(clipPoly(poly, [p[0] - slack, p[1] - slack, 2 * slack, 2 * slack])) > 0
}

/**
 * An element's resting clip: the clip its last `keyframes` step that has one ends on (the
 * step holds its last frame), else its `clipShape`; undefined without one.
 */
export function restingClip(el: CanvasElement): MotionFrame | undefined {
  const steps = [...(el.animation ? [el.animation] : []), ...(el.animations ?? [])]
  let clip: MotionFrame | undefined
  for (const s of steps) {
    if (s.effect !== 'keyframes') continue
    const list = parseKeyframes(s.params?.kf)
    const end = list.length ? keyframesAt(list, 1) : undefined
    if (end && clipOf(end, 1, 1)) clip = end
  }
  return clip ?? (el.clipShape as MotionFrame | undefined)
}

/** a clip (a frame's or a `clipShape`) as a polygon in its box (0..w, 0..h), px; undefined without one */
export function clipOutline(f: MotionFrame | undefined, w: number, h: number): Pt[] | undefined {
  const shape = f && clipOf(f, w, h)
  if (!shape) return undefined
  if ('rect' in shape) return corners(shape.rect)
  if ('poly' in shape) {
    const pts: Pt[] = []
    for (let i = 0; i + 1 < shape.poly.length; i += 2)
      pts.push([shape.poly[i]!, shape.poly[i + 1]!])
    return pts
  }
  const [cx, cy, rx, ry] = 'circle' in shape ? [...shape.circle, shape.circle[2]] : shape.ellipse
  return Array.from({ length: 48 }, (_, k): Pt => {
    const a = (k / 48) * 2 * Math.PI
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  })
}
