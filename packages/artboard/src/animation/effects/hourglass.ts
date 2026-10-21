// SPDX-License-Identifier: Apache-2.0
// Hourglass (docs/spec/motion.md, 2.9 H): it flips half a turn every 2 s with a little
// overshoot, while three grains of sand fall through its neck. A loop of two flips.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect, Piece } from '../registry'
import { clamp, EPS, r2, STOP } from './humour'

export const hourglass: MotionEffect = {
  id: 'hourglass',
  kind: 'loop',
  duration: 4000,
  easing: 'linear',
  params: { sand: '#d9a441', stop: STOP },
  keyframes: () => [
    { o: 0, rotate: 0 },
    { o: 0.425, rotate: 0 },
    { o: 0.475, rotate: 190 },
    { o: 0.5, rotate: 180 },
    { o: 0.925, rotate: 180 },
    { o: 0.975, rotate: 370 },
    { o: 1, rotate: 360 },
  ],
  pieces: ({ box, params }) => {
    const g = r2(clamp(Math.min(box.width, box.height) * 0.04, 3, 10))
    const top = box.height / 2
    const fall = r2(box.height * 0.28)
    return [0, 1, 2].map((k): Piece => {
      const kf: MotionKeyframe[] = [{ o: 0, opacity: 0, y: 0 }]
      // each grain falls once in each half, while the glass stands
      for (const half of [0, 0.5]) {
        const a = r2(half + 0.04 + k * 0.12)
        const b = r2(a + 0.12)
        kf.push(
          { o: a - EPS, opacity: 0, y: 0 },
          { o: a, opacity: 1, y: 0 },
          { o: b, opacity: 1, y: fall },
          { o: b + EPS, opacity: 0, y: 0 },
        )
      }
      kf.push({ o: 1, opacity: 0, y: 0 })
      const look = 'dot'
      return {
        look,
        x: r2(box.width / 2 - g / 2),
        y: r2(top),
        w: g,
        h: g,
        color: String(params.sand),
        kf,
      }
    })
  },
  reduced: 'none',
  pptx: { effect: 'spin', lossy: true },
  video: 'exact; the grains are drawn over the glass',
}
