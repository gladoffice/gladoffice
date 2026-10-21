// SPDX-License-Identifier: Apache-2.0
// Stamp (docs/spec/motion.md, 2.7): comes down from 130 % with a seeded turn, lands hard at
// 120 ms, then the ink spreads a little and settles.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { r3 } from './units'

export const stamp: MotionEffect = {
  id: 'stamp',
  kind: 'entrance',
  duration: 360,
  // a fall gathers speed
  easing: 'ease-in',
  keyframes: (ctx) => {
    const r = mulberry32(ctx.seed)
    const turn = (r() < 0.5 ? -1 : 1) * (4 + 4 * r())
    const land = Math.min(0.9, 120 / Math.max(1, ctx.duration))
    return [
      { o: 0, opacity: 0, scale: 1.3, rotate: r3(turn) },
      { o: r3(land * 0.4), opacity: 1 },
      { o: r3(land), scale: 1, rotate: 0 },
      { o: r3(land + (1 - land) * 0.35), scale: 1.015 },
      { o: 1, scale: 1 },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
