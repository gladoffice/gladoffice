// SPDX-License-Identifier: Apache-2.0
// Float (docs/spec/motion.md, 2.9): a loop drifting up and down on a sine-like curve, the
// side it goes first from the seed, so it starts and ends at rest.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { pageUnit, r3 } from './units'

export const float: MotionEffect = {
  id: 'float',
  kind: 'loop',
  duration: 5000,
  easing: 'ease-in-out',
  params: { amount: 6 },
  keyframes: (ctx) => {
    const a =
      (mulberry32(ctx.seed)() < 0.5 ? -1 : 1) * Number(ctx.params.amount) * pageUnit(ctx.page)
    return [
      { o: 0.25, y: r3(-a) },
      { o: 0.75, y: r3(a) },
    ]
  },
  reduced: 'none',
  // PowerPoint: one cycle of a path would repeat; loops are left out and listed (9.4)
  pptx: { effect: 'motionPath', lossy: true },
  video: 'exact',
}
