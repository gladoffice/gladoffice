// SPDX-License-Identifier: Apache-2.0
// Glitch in (docs/spec/motion.md, 2.7 and 9.17): RGB-split slices jump for 300 ms, then
// lock. Horizontal slices appear in seeded order, each first a seeded part of its width
// (one clip polygon), while the element jumps sideways and its colour plates split
// horizontally and its hue jumps. What shows only grows from frame to frame, so it never
// flashes (WCAG 2.3.1).
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { r2 } from './kit-sig'

/** the glitch's length and frame, ms */
export const GLITCH = 300
const FRAME = 60

/** slices stacked down the box, each [left, right] in %: one polygon, down the right, up the left */
function slicesPolygon(spans: [number, number][]): number[] {
  const n = spans.length
  const pts: number[] = []
  spans.forEach(([, r], i) => pts.push(r, (100 * i) / n, r, (100 * (i + 1)) / n))
  for (let i = n - 1; i >= 0; i--)
    pts.push(spans[i]![0], (100 * (i + 1)) / n, spans[i]![0], (100 * i) / n)
  return pts.map(r2)
}

export const glitchIn: MotionEffect = {
  id: 'glitch-in',
  kind: 'entrance',
  duration: 450,
  easing: 'steps(1,end)',
  params: { slices: 6 },
  keyframes: ({ params, seed, duration, box }) => {
    const n = Math.max(2, Math.min(16, Math.round(num(params.slices, 6))))
    const rand = mulberry32(seed)
    const D = Math.max(1, duration)
    const glitch = Math.min(GLITCH, D * 0.8)
    const frames = Math.max(2, Math.round(glitch / FRAME))
    const each = glitch / frames
    // each slice: when it appears, and its span growing to the whole width
    const appear = Array.from({ length: n }, () => Math.floor(rand() * (frames - 1)))
    appear[Math.floor(rand() * n)] = 0
    const spans: [number, number][] = Array.from({ length: n }, () => [50, 50])
    const kf: MotionKeyframe[] = []
    for (let f = 0; f < frames; f++) {
      for (let i = 0; i < n; i++) {
        if (appear[i]! > f) continue
        const [l, r] = spans[i]!
        // a slice only grows: a new seeded part of the width, never less than before
        const nl = Math.min(l, rand() * 60)
        const nr = Math.max(r, 40 + rand() * 60)
        spans[i] = [nl, f === frames - 1 ? Math.max(nr, 100) : nr]
      }
      const jump = (rand() - 0.5) * 0.06 * box.width
      const split = 4 + rand() * 6
      kf.push({
        o: Math.round(((f * each) / D) * 1e4) / 1e4,
        polygon: slicesPolygon(spans),
        x: r2(jump),
        plates: [r2(split), 0],
        hue: Math.round((rand() - 0.5) * 60),
      })
    }
    // locked
    const lock = Math.round((glitch / D) * 1e4) / 1e4
    const whole = slicesPolygon(Array.from({ length: n }, () => [0, 100] as [number, number]))
    kf.push({ o: Math.round(lock * 1e4) / 1e4, polygon: whole, x: 0, plates: [0, 0], hue: 0 })
    if (lock < 1) kf.push({ o: 1, polygon: whole, x: 0, plates: [0, 0], hue: 0 })
    return kf
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
