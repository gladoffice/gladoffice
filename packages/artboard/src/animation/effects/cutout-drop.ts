// SPDX-License-Identifier: Apache-2.0
// Cut-out drop (docs/spec/motion.md, 2.7): a paper cut-out drops on twos, fluttering twice
// (a seeded side, dying away), its shadow tightening as it lands.
import { easing } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { pageUnit, r3 } from './units'

const settle = easing('settle')

export const cutoutDrop: MotionEffect = {
  id: 'cutout-drop',
  kind: 'entrance',
  duration: 900,
  // each frame holds for 1/12 s (timeline.ts samples it on twos)
  easing: 'linear',
  fps: 12,
  params: { flutter: 2 },
  sample: (q, ctx) => {
    const k = 1 - settle(q)
    const unit = pageUnit(ctx.page)
    const side = mulberry32(ctx.seed)() < 0.5 ? -1 : 1
    return {
      opacity: r3(Math.min(1, q * 5)),
      y: r3(-60 * unit * k),
      rotate: r3(side * 6 * Math.sin(2 * Math.PI * Number(ctx.params.flutter) * q) * k),
      lift: r3(30 * unit * k),
    }
  },
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction: 'top', lossy: true },
  video: 'exact',
}
