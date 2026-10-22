// SPDX-License-Identifier: Apache-2.0
// What the signature effects share (docs/spec/motion.md, 9.17): stepped frames, seeded
// Voronoi cells of the box, polygons in % of the box. Not an effect itself.
import { cssEasing } from '../easing'
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'

/** rounded to 1/100 %, so compiled keyframes stay small and stable */
export const r2 = (n: number) => Math.round(n * 100) / 100 || 0

/**
 * Keyframes of `at` held for 1/`fps` s each over a run of `duration` ms (at least 6, at most
 * 60), `at` taking the run's progress at the frame (play them with `steps(1,end)`); the
 * last keyframe is the end.
 */
export function heldFrames(
  duration: number,
  fps: number,
  at: (q: number) => Omit<MotionKeyframe, 'o'>,
): MotionKeyframe[] {
  const n = Math.max(6, Math.min(60, Math.round((Math.max(0, duration) / 1000) * fps)))
  return Array.from({ length: n + 1 }, (_, i) => ({ o: r2((i / n) * 100) / 100, ...at(i / n) }))
}

/** a convex cell: x y pairs in % of the box, and its area in %² */
export interface Cell {
  pts: number[]
  area: number
}

/** a polygon (x y pairs) cut by the half-plane a·x + b·y ≤ c */
function cut(pts: number[], a: number, b: number, c: number): number[] {
  const out: number[] = []
  const n = pts.length / 2
  for (let i = 0; i < n; i++) {
    const x1 = pts[2 * i]!
    const y1 = pts[2 * i + 1]!
    const x2 = pts[(2 * i + 2) % pts.length]!
    const y2 = pts[(2 * i + 3) % pts.length]!
    const d1 = a * x1 + b * y1 - c
    const d2 = a * x2 + b * y2 - c
    if (d1 <= 0) out.push(x1, y1)
    if (d1 * d2 < 0) {
      const k = d1 / (d1 - d2)
      out.push(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k)
    }
  }
  return out
}

const area = (pts: number[]) => {
  let s = 0
  for (let i = 0; i < pts.length; i += 2) {
    const j = (i + 2) % pts.length
    s += pts[i]! * pts[j + 1]! - pts[j]! * pts[i + 1]!
  }
  return Math.abs(s) / 2
}

/**
 * `count` seeded Voronoi cells covering the box (% of it, the box's aspect taken into
 * account so cells are not stretched): panes of glass, regions of a colouring book.
 */
export function voronoi(seed: number, count: number, aspect: number): Cell[] {
  const rand = mulberry32(seed)
  const n = Math.max(2, Math.min(40, Math.round(count)))
  // jittered on a grid, so cells are of similar size
  const cols = Math.max(1, Math.round(Math.sqrt(n * aspect)))
  const rows = Math.max(1, Math.ceil(n / cols))
  const sites: [number, number][] = []
  for (let k = 0; k < n; k++) {
    const i = k % cols
    const j = Math.floor(k / cols) % rows
    sites.push([((i + 0.15 + 0.7 * rand()) / cols) * 100, ((j + 0.15 + 0.7 * rand()) / rows) * 100])
  }
  const k = Math.max(0.01, aspect)
  return sites.map(([x, y], i) => {
    let pts = [0, 0, 100, 0, 100, 100, 0, 100]
    sites.forEach(([ox, oy], j) => {
      if (j === i || pts.length < 6) return
      // the bisector in the box's true proportions (x scaled by the aspect)
      const a = (ox - x) * k * k
      const b = oy - y
      const c = (a * (ox + x) + b * (oy + y)) / 2
      pts = cut(pts, a, b, c)
    })
    pts = pts.map(r2)
    return { pts, area: area(pts) }
  })
}

/**
 * x y pairs in % as a CSS polygon(); with `grow`, each point `grow` px further from the
 * points' centre on each axis, so neighbouring regions overlap (docs/spec/motion.md, 9.20)
 */
export const polygonOf = (pts: number[], grow = 0) => {
  const n = pts.length / 2 || 1
  let cx = 0
  let cy = 0
  for (let i = 0; i + 1 < pts.length; i += 2) {
    cx += pts[i]! / n
    cy += pts[i + 1]! / n
  }
  const at = (v: number, c: number) =>
    grow && v !== c ? `calc(${v}% ${v > c ? '+' : '-'} ${grow}px)` : `${v}%`
  const out: string[] = []
  for (let i = 0; i + 1 < pts.length; i += 2) out.push(`${at(pts[i]!, cx)} ${at(pts[i + 1]!, cy)}`)
  return `polygon(${out.join(',')})`
}

/** a CSS easing for overlay keyframes (an id of 1.4), linear where CSS has none */
export const cssOf = (id: string) => cssEasing(id) ?? 'linear'
