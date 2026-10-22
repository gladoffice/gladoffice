// SPDX-License-Identifier: Apache-2.0
// Stamp (docs/spec/motion.md, 2.7): comes down from 130 % with a seeded turn, lands hard at
// 120 ms, then the ink spreads a little and settles. With `shake`, the page jolts down as it
// lands and springs back (9.26).
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { pageUnit, r3 } from './units'

export const stamp: MotionEffect = {
  id: 'stamp',
  kind: 'entrance',
  duration: 360,
  // a fall gathers speed
  easing: 'ease-in',
  params: { shake: false },
  keyframes: (ctx) => {
    const r = mulberry32(ctx.seed)
    const turn = (r() < 0.5 ? -1 : 1) * (4 + 4 * r())
    const land = Math.min(0.9, 120 / Math.max(1, ctx.duration))
    // the page's jolt, a share of 6 page px down (every keyframe carries it, as the
    // player plays it)
    const jolt =
      ctx.params.shake === true || ctx.params.shake === 'true' ? 6 * pageUnit(ctx.page) : 0
    const at = (k: number) => (jolt ? { shake: [0, r3(jolt * k)] as [number, number] } : {})
    return [
      { o: 0, opacity: 0, scale: 1.3, rotate: r3(turn), ...at(0) },
      { o: r3(land * 0.4), opacity: 1, ...at(0) },
      { o: r3(land), scale: 1, rotate: 0, ...at(0) },
      ...(jolt ? [{ o: r3(land + (1 - land) * 0.12), ...at(1) }] : []),
      { o: r3(land + (1 - land) * 0.35), scale: 1.015, ...at(-0.35) },
      { o: 1, scale: 1, ...at(0) },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
