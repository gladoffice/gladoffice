// SPDX-License-Identifier: Apache-2.0
// Confetti (docs/spec/motion.md, 2.10 and 9.10): one burst of seeded paper pieces from the
// element (its centre, or its two lower corners with `origins` 2), thrown up and slowed by
// the air, then falling and turning over, gone by the end (2.4 s). The element itself
// stays as it is.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { mulberry32 } from '../random'
import { colorsOf, round } from './kit-b2'

export const CONFETTI_COLORS = ['#f94144', '#f8961e', '#f9c74f', '#90be6d', '#43aa8b', '#577590']

/** the moments (share of the run) each piece has a keyframe at */
const AT = [0, 0.06, 0.15, 0.3, 0.5, 0.75, 1]

export const confetti: MotionEffect = {
  id: 'confetti',
  kind: 'emphasis',
  duration: 2400,
  easing: 'linear',
  params: { count: 60, origins: 1, colors: '' },
  keyframes: () => [],
  pieces: ({ box, page, params, seed, duration }) => {
    const rand = mulberry32(seed)
    const between = (a: number, b: number) => a + (b - a) * rand()
    // at most 64 pieces a step (timeline.ts)
    const count = Math.max(0, Math.min(64, Math.round(Number(params.count) || 0)))
    const colors = colorsOf(params.colors, CONFETTI_COLORS)
    const two = Number(params.origins) === 2
    const unit = page.height / 1080
    const seconds = Math.max(0.1, duration / 1000)
    const out: Piece[] = []
    for (let i = 0; i < count; i++) {
      const left = two && i % 2 === 0
      const ox = two ? (left ? 0.1 : 0.9) * box.width : box.width / 2
      const oy = two ? box.height : box.height / 2
      // upwards: straight up from one origin, inwards from two
      const deg = two ? (left ? -60 : -120) + between(-25, 25) : -90 + between(-70, 70)
      const a = (deg * Math.PI) / 180
      const reach = between(0.25, 0.5) * page.height
      const fall = between(0.2, 0.32) * page.height
      const sway = between(6, 16) * unit
      const flips = between(1, 3)
      const spin = between(-1, 1) * 400
      const phase = between(0, 2 * Math.PI)
      const w = round(between(8, 14) * unit, 10)
      const h = round(between(5, 9) * unit, 10)
      const kf = AT.map((q): MotionKeyframe => {
        const t = q * seconds
        // the throw, slowed by the air (0.18 s), and the fall at the speed the air allows
        const thrown = 1 - Math.exp(-t / 0.18)
        const dropped = t - 0.35 * (1 - Math.exp(-t / 0.35))
        return {
          o: q,
          x: round(Math.cos(a) * reach * thrown + sway * Math.sin(5 * t + phase) * Math.min(1, t)),
          y: round(Math.sin(a) * reach * thrown + fall * dropped),
          rotate: round(spin * q),
          ry: round(360 * flips * q),
          scale: q === 0 ? 0.4 : 1,
          opacity: q < 0.75 ? 1 : q < 1 ? 0.6 : 0,
        }
      })
      out.push({
        look: rand() < 0.3 ? 'dot' : 'paper',
        x: round(ox - w / 2),
        y: round(oy - h / 2),
        w,
        h,
        color: colors[i % colors.length]!,
        kf,
      })
    }
    return out
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; the pieces are drawn over the element',
}
