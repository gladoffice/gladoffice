// SPDX-License-Identifier: Apache-2.0
// Drop (docs/spec/motion.md, 2.2): falls in from above on a bouncy spring, as a card lands;
// its bounces stay above its place, a seeded turn dies away, its shadow closes in.
// `from: 'edge'` slides it in from the nearest page edge instead.
import type { MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import { pageUnit, r3 } from './units'

export const drop: MotionEffect = {
  id: 'drop',
  kind: 'entrance',
  duration: 1530,
  easing: 'spring-bouncy',
  params: { height: 60, from: 'above', rotate: 3 },
  sample: (p, ctx) => {
    // the spring overshoots: its distance from rest, so a bounce goes up, never through
    const k = Math.abs(1 - p)
    const unit = pageUnit(ctx.page)
    const turn = (mulberry32(ctx.seed)() * 2 - 1) * Number(ctx.params.rotate)
    let x = 0
    let y = -Number(ctx.params.height) * unit * k
    if (ctx.params.from === 'edge') {
      const { box, page } = ctx
      // how far it travels to be just off each edge: left, right, top, bottom
      const off = [box.x + box.width, page.width - box.x, box.y + box.height, page.height - box.y]
      const side = off.indexOf(Math.min(...off))
      x = side === 0 ? -off[0]! * k : side === 1 ? off[1]! * k : 0
      y = side === 2 ? -off[2]! * k : side === 3 ? off[3]! * k : 0
    }
    return {
      opacity: r3(Math.min(1, p * 4)),
      x: r3(x),
      y: r3(y),
      rotate: r3(turn * k),
      lift: r3(24 * unit * Math.min(1, k)),
    }
  },
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction: 'top', lossy: true },
  video: 'exact',
}
