// SPDX-License-Identifier: Apache-2.0
// The platformer hero's way through the world (docs/spec/fly-through.md, 3.1): auto-jump
// arcs from the items, the hero's height and the ground; the walk phase from the distance;
// coins popping by the hero's x. Pure: nothing is keyed by hand and nothing keeps state.
import type { StripRole } from '../../types-fly-through'

/** an item where the hero meets it: world x, heights above the ground line (up positive) */
export interface Obstacle {
  role: StripRole
  left: number
  right: number
  bottom: number
  top: number
}

/** one jump: off the ground at x0 (height b0), back on it at x1 (height b1), `apex` above */
export interface Arc {
  x0: number
  x1: number
  b0: number
  b1: number
  apex: number
}

export type HeroPose = 'idle' | 'walk' | 'jump-crouch' | 'jump-up' | 'jump-down' | 'land'

/** the hero's take-off and landing distance from an obstacle, and its clearance, in H */
const REACH = 0.6
const CLEARANCE = 0.25
/** a step down lands this far (in H) past its edge */
const DROP = 0.9
/** a coin's middle meets the hero's chest, this high above the feet (in H) */
const CHEST = 0.6
/** the walk cycle's length (in H) */
const STRIDE = 0.9

const smooth = (s: number) => s * s * (3 - 2 * s)

/** the ground's height at x: the highest step over it (a gap is jumped, never stood in) */
export function groundAt(obstacles: readonly Obstacle[], x: number): number {
  let g = 0
  for (const o of obstacles)
    if (o.role === 'step' && x >= o.left && x < o.right) g = Math.max(g, o.top)
  return g
}

interface Need {
  x0: number
  x1: number
  /** the feet must be at least this high at these x */
  points: [number, number][]
  /** a coin only: no clearance of its own */
  coin: boolean
}

function needs(obstacles: readonly Obstacle[], H: number): Need[] {
  const out: Need[] = []
  const clear = CLEARANCE * H
  const reach = REACH * H
  for (const o of obstacles) {
    const across = (top: number): [number, number][] =>
      Array.from({ length: 9 }, (_, i) => [o.left + ((o.right - o.left) * i) / 8, top])
    // a piece floating above the hero's head is walked under
    if (
      (o.role === 'block' || o.role === 'hazard') &&
      o.bottom - groundAt(obstacles, o.left) > 1.05 * H
    )
      continue
    if (o.role === 'block' || o.role === 'hazard')
      out.push({
        x0: o.left - reach,
        x1: o.right + reach,
        points: across(o.top + clear),
        coin: false,
      })
    else if (o.role === 'gap') {
      const edge = Math.max(groundAt(obstacles, o.left - 1e-6), groundAt(obstacles, o.right))
      out.push({
        x0: o.left - reach,
        x1: o.right + reach,
        points: across(edge + clear),
        coin: false,
      })
    } else if (o.role === 'step') {
      const below = groundAt(
        obstacles.filter((s) => s !== o),
        o.left - 1e-6,
      )
      if (o.top > below)
        out.push({
          x0: o.left - reach,
          x1: o.left + reach,
          points: [[o.left, o.top + clear]],
          coin: false,
        })
      out.push({ x0: o.right, x1: o.right + DROP * H, points: [], coin: false })
    } else if (o.role === 'coin') {
      const mid = (o.left + o.right) / 2
      const feet = (o.bottom + o.top) / 2 - CHEST * H
      const lift = feet - groundAt(obstacles, mid)
      // within reach: above the chest of a hero walking by, and not out of a jump's height
      if (lift > 0.05 * H && lift <= 1.6 * H)
        out.push({ x0: o.left - reach, x1: o.right + reach, points: [[mid, feet]], coin: true })
    }
  }
  return out.sort((a, b) => a.x0 - b.x0)
}

/** the base of an arc at s: the ground line eased between its two ends */
const baseAt = (arc: Arc, s: number) => arc.b0 + (arc.b1 - arc.b0) * smooth(s)

/** the jump arcs over the obstacles, overlapping ones merged into one, in x order */
export function jumpArcs(obstacles: readonly Obstacle[], H: number): Arc[] {
  const merged: Need[] = []
  for (const need of needs(obstacles, H)) {
    const last = merged[merged.length - 1]
    if (last && need.x0 < last.x1) {
      last.x1 = Math.max(last.x1, need.x1)
      last.points.push(...need.points)
      last.coin &&= need.coin
    } else merged.push({ ...need, points: [...need.points] })
  }
  return merged.map((need) => {
    const arc: Arc = {
      x0: need.x0,
      x1: need.x1,
      b0: groundAt(obstacles, need.x0 - 1e-6),
      b1: groundAt(obstacles, need.x1 + 1e-6),
      apex: need.coin ? 0 : CLEARANCE * H,
    }
    for (const [x, height] of need.points) {
      const s = Math.min(0.98, Math.max(0.02, (x - arc.x0) / (arc.x1 - arc.x0)))
      arc.apex = Math.max(arc.apex, (height - baseAt(arc, s)) / (4 * s * (1 - s)))
    }
    return arc
  })
}

/** the arc the hero is on at x */
export const arcAt = (arcs: readonly Arc[], x: number) => arcs.find((a) => x > a.x0 && x < a.x1)

/** the height of the hero's feet above the ground line at x */
export function feetAt(arcs: readonly Arc[], obstacles: readonly Obstacle[], x: number): number {
  const arc = arcAt(arcs, x)
  if (!arc) return groundAt(obstacles, x)
  const s = (x - arc.x0) / (arc.x1 - arc.x0)
  return baseAt(arc, s) + arc.apex * 4 * s * (1 - s)
}

/** the walk cycle's phase at x, 0 … 1: the distance over the stride, so the feet never slide */
export function walkPhase(x: number, H: number): number {
  const stride = STRIDE * H
  const phase = (x % stride) / stride
  return phase < 0 ? phase + 1 : phase
}

/** the walk frame at x, of `count` */
export const walkFrame = (x: number, H: number, count: number) =>
  Math.min(count - 1, Math.floor(walkPhase(x, H) * count))

/** the hero's pose at x, walking in `dir` (1 forward, -1 back, 0 standing) */
export function heroPose(
  arcs: readonly Arc[],
  obstacles: readonly Obstacle[],
  x: number,
  H: number,
  dir: -1 | 0 | 1,
): HeroPose {
  const arc = arcAt(arcs, x)
  const way = dir === 0 ? 1 : dir
  if (arc) {
    const s = (x - arc.x0) / (arc.x1 - arc.x0)
    const along = way > 0 ? s : 1 - s
    if (dir !== 0 && along < 0.08) return 'jump-crouch'
    const rising = feetAt(arcs, obstacles, x + way) - feetAt(arcs, obstacles, x - way) > 0
    return rising ? 'jump-up' : 'jump-down'
  }
  if (dir === 0) return 'idle'
  const landed = arcs.some((a) =>
    way > 0 ? x >= a.x1 && x - a.x1 < 0.15 * H : x <= a.x0 && a.x0 - x < 0.15 * H,
  )
  return landed ? 'land' : 'walk'
}

/** a coin's pop by the hero's x: shown until the hero passes its middle, gone 0.3 H later */
export function coinPop(
  heroX: number,
  coin: { left: number; right: number },
  H: number,
): { scale: number; opacity: number } {
  const p = Math.min(1, Math.max(0, (heroX - (coin.left + coin.right) / 2) / (0.3 * H)))
  return { scale: 1 + 0.4 * p, opacity: 1 - p }
}
