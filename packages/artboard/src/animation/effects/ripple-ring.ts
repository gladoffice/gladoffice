// SPDX-License-Identifier: Apache-2.0
// Ripple ring (docs/spec/motion.md, 9.11; benthica's sonar ping, qubit's detector ring,
// fresnel's foghorn): `rings` outlines grow from a point of the element, `gap` ms apart,
// from 6 % of `radius` to all of it while they fade, on benthica's curve. The element itself
// does not move; as a loop the rings go out once a period.
import { cubicBezier } from '../easing'
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { num } from './kit'
import { colorsOf } from './kit-b2'
import { r3 } from './kit-gallery'

const EASE = cubicBezier(0.18, 0.9, 0.32, 1)

export const rippleRing: MotionEffect = {
  id: 'ripple-ring',
  kind: 'emphasis',
  duration: 1800,
  easing: 'linear',
  params: { rings: 3, gap: 160, line: 2, x: 50, y: 50 },
  keyframes: () => [],
  pieces: ({ box, params, duration }): Piece[] => {
    const n = Math.max(1, Math.min(8, Math.round(num(params.rings, 3))))
    const D = Math.max(1, duration)
    const gap = Math.min(num(params.gap, 160), (D * 0.5) / Math.max(1, n - 1))
    const run = D - gap * (n - 1)
    const R = Math.max(
      1,
      num(params.radius, Math.max(60, (3 * Math.max(box.width, box.height)) / 2)),
    )
    const cx = (num(params.x, 50) / 100) * box.width
    const cy = (num(params.y, 50) / 100) * box.height
    const color = colorsOf(params.color, [''])[0]
    return Array.from({ length: n }, (_, i): Piece => {
      const a = (i * gap) / D
      const kf: MotionKeyframe[] = [{ o: 0, opacity: 0, scale: 0.06 }]
      if (a > 0) kf.push({ o: r3(a), opacity: 0, scale: 0.06 })
      for (let k = 0; k <= 12; k++) {
        const q = EASE(k / 12)
        kf.push({
          o: r3(Math.min(1, a + ((k / 12) * run) / D)),
          opacity: r3(0.95 * (1 - q)),
          scale: r3(0.06 + 0.94 * q),
        })
      }
      // gone until the step ends
      if (kf.at(-1)!.o < 1) kf.push({ o: 1, opacity: 0, scale: 1 })
      return {
        look: 'ring',
        x: r3(cx - R),
        y: r3(cy - R),
        w: r3(2 * R),
        h: r3(2 * R),
        line: num(params.line, 2),
        ...(color ? { color } : {}),
        kf,
      }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'pieces: rings drawn as circle outlines',
}
