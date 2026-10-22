// SPDX-License-Identifier: Apache-2.0
// What the gallery effects share (docs/spec/motion.md, 9.13): a turn about a pivot, the
// timing of members one after another, a seed point among a group's children.
import type { Box } from '../orders'
import { originPoint } from '../orders'
import type { EffectContext, Kid } from '../registry'

export const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0

/** a pivot of the box in % of it: an edge's middle, the centre, or "x,y" */
export function pivotOf(v: unknown, fallback = 'top'): [number, number] {
  const named: Record<string, [number, number]> = {
    top: [50, 0],
    bottom: [50, 100],
    left: [0, 50],
    right: [100, 50],
    centre: [50, 50],
  }
  const s = String(v ?? fallback)
  const pct = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(s)
  return pct ? [Number(pct[1]), Number(pct[2])] : (named[s] ?? named[fallback]!)
}

/**
 * The element turned by `deg` about a pivot (% of its box) instead of its centre: the turn
 * and the move that keeps the pivot in place, with the element's own rotation.
 */
export function pivotTurn(box: EffectContext['box'], pivot: [number, number], deg: number) {
  // the pivot from the centre, in the element's own (unturned) frame
  const px = ((pivot[0] - 50) / 100) * box.width
  const py = ((pivot[1] - 50) / 100) * box.height
  const t = (deg * Math.PI) / 180
  // the centre moves by (I − R(t))(−p) = R(t)p − p, in the element's frame
  const dx = px - (px * Math.cos(t) - py * Math.sin(t))
  const dy = py - (px * Math.sin(t) + py * Math.cos(t))
  const own = (box.rotation * Math.PI) / 180
  return {
    rotate: r3(deg),
    x: r3(dx * Math.cos(own) - dy * Math.sin(own)),
    y: r3(dx * Math.sin(own) + dy * Math.cos(own)),
  }
}

/** each child's centre (relative to the group) */
export const centre = (k: Kid) => ({ x: k.x + k.width / 2, y: k.y + k.height / 2 })

/**
 * A seed point among a group's children: a child's id (its centre), else a named point or
 * "x,y" % of their bounds (orders.ts originPoint).
 */
export function seedPoint(kids: readonly Kid[], origin: unknown) {
  const k = kids.find((c) => c.id === origin)
  if (k) return centre(k)
  return originPoint(kids as readonly Box[], String(origin ?? 'centre'))
}

/**
 * Runs of `n` items one after another within `total` ms, as text segments are timed
 * (docs/spec/motion.md, 9.9): each runs at least `share` of the whole, `stagger` apart at
 * most, so the last ends with the whole.
 */
export function inTurn(n: number, total: number, stagger: number, share = 0.5) {
  const D = Math.max(1, total)
  let run = Math.max(D * share, D - stagger * (n - 1))
  run = Math.min(run, D)
  const st = n > 1 ? Math.min(stagger, (D - run) / (n - 1)) : 0
  if (n > 1) run = D - st * (n - 1)
  return { run, st }
}
