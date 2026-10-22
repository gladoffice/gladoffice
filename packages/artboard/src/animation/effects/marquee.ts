// SPDX-License-Identifier: Apache-2.0
// Marquee (docs/spec/motion.md, 6.4 and 9.11): a band slides by its own width each period
// with a copy of itself right behind it, so it never empties; the page clips it.
import type { EffectContext, MotionEffect } from '../registry'
import { r3 } from './units'

/** one period, ms: the band's width at `speed` px/s (at 1440 wide, scaled with the page) */
const period = (ctx: EffectContext) =>
  Math.max(
    1000,
    Math.round(
      (ctx.box.width / Math.max(1, (Number(ctx.params.speed) * ctx.page.width) / 1440)) * 1000,
    ),
  )

/** which way it goes: −1 to the left, 1 to the right */
const way = (ctx: EffectContext) => (ctx.params.direction === 'right' ? 1 : -1)

export const marquee: MotionEffect = {
  id: 'marquee',
  kind: 'loop',
  duration: 10000,
  easing: 'linear',
  params: { speed: 60, direction: 'left' },
  period,
  keyframes: (ctx) => [
    { o: 0, x: 0 },
    { o: 1, x: r3(way(ctx) * ctx.box.width) },
  ],
  pieces: (ctx) => {
    const w = ctx.box.width
    return [
      {
        look: 'ghost',
        x: r3(-way(ctx) * w),
        y: 0,
        w,
        h: ctx.box.height,
        kf: [
          { o: 0, x: 0 },
          { o: 1, x: r3(way(ctx) * w) },
        ],
      },
    ]
  },
  reduced: 'none',
  pptx: null,
  video: 'exact; periodic',
}
