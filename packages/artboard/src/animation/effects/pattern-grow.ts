// SPDX-License-Identifier: Apache-2.0
// Pattern grow (docs/spec/motion.md, 2.7 and 9.17): a pattern is constructed from its
// centre by symmetry. On a group, the children by ring (their distance from the group's
// centre) and within a ring by their sector of `fold` (the motif, then its rotations), each
// scaling in from half its size, rings `stagger` apart. On another element, a star clip of
// `fold` points grows ring by ring, turning half a sector into place, until it covers the box.
import { easing } from '../easing'
import type { Kid, MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { centre } from './kit-gallery'
import { r2 } from './kit-sig'

/** the rings the star grows by */
const RINGS = 4

/** each child's ring (distances parted where they jump) and sector of `fold` about `c` */
export function ringsOf(kids: readonly Kid[], fold: number): { ring: number; sector: number }[] {
  const c = kids.reduce(
    (a, k) => ({ x: a.x + centre(k).x / kids.length, y: a.y + centre(k).y / kids.length }),
    { x: 0, y: 0 },
  )
  const d = kids.map((k) => Math.hypot(centre(k).x - c.x, centre(k).y - c.y))
  const far = Math.max(1, ...d)
  const sorted = [...d].sort((a, b) => a - b)
  // a new ring where the distance jumps by more than 8 % of the farthest
  const starts = [sorted[0] ?? 0]
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i]! - sorted[i - 1]! > 0.08 * far) starts.push(sorted[i]!)
  return kids.map((k, i) => {
    let ring = 0
    while (ring + 1 < starts.length && d[i]! >= starts[ring + 1]! - 1e-6) ring++
    const a = (Math.atan2(centre(k).y - c.y, centre(k).x - c.x) * 180) / Math.PI + 90
    const sector = Math.floor((((a % 360) + 360) % 360) / (360 / fold)) % fold
    return { ring, sector }
  })
}

/** a star of `fold` points about the centre: outer radius `R`, inner `k`·R, turned `turn`° */
function star(fold: number, R: number, k: number, turn: number): number[] {
  const out: number[] = []
  for (let i = 0; i < fold * 2; i++) {
    const a = ((turn - 90 + (180 / fold) * i) * Math.PI) / 180
    const r = i % 2 ? R * k : R
    out.push(r2(50 + r * Math.cos(a)), r2(50 + r * Math.sin(a)))
  }
  return out
}

export const patternGrow: MotionEffect = {
  id: 'pattern-grow',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  params: { fold: 8, stagger: 120 },
  keyframes: ({ kids, params }) => {
    if (kids) return []
    const fold = Math.max(3, Math.min(16, Math.round(num(params.fold, 8))))
    // the polygon covers the box (its corners at 70.7 % from the centre) at the end
    const end = 71 / Math.cos(Math.PI / (2 * fold)) + 1
    const ease = easing('settle')
    const n = RINGS * 6
    return Array.from({ length: n + 1 }, (_, i) => {
      const q = i / n
      const ring = Math.min(RINGS - 1, Math.floor(q * RINGS))
      const grown = q >= 1 ? RINGS : ring + ease(q * RINGS - ring)
      const R = (end * grown) / RINGS
      return {
        o: Math.round(q * 1e4) / 1e4,
        polygon: star(fold, R, 0.45 + 0.55 * q, (1 - q) * (-180 / fold)),
        ...(i === 0 ? { opacity: 0 } : i === 2 ? { opacity: 1 } : {}),
      }
    })
  },
  members: ({ kids = [], params, duration }) => {
    const fold = Math.max(1, Math.min(16, Math.round(num(params.fold, 8))))
    const D = Math.max(1, duration)
    const places = ringsOf(kids, fold)
    const rings = Math.max(0, ...places.map((p) => p.ring))
    const run = Math.min(500, D * 0.5)
    // the rings `stagger` apart, a sector a few ms after the one before, fitted to the run
    const inRing = (s: number) => (s / fold) * Math.min(60, num(params.stagger, 120) / 2)
    const wanted = rings * num(params.stagger, 120) + inRing(fold - 1)
    const k = wanted > 0 ? Math.min(1, (D - run) / wanted) : 0
    return places.map((p, index) => ({
      index,
      at: Math.round((p.ring * num(params.stagger, 120) + inRing(p.sector)) * k),
      duration: Math.round(run),
      effect: 'scale-in',
      params: { from: 0.5 },
    }))
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
