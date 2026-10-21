// SPDX-License-Identifier: Apache-2.0
// Squash pop (docs/spec/motion.md, 2.7 and 1.4): pops up from nothing on a bouncy spring,
// stretched along its growth by its speed and squashed as it springs back; volume is kept.
import { springAt, springDuration, SPRINGS } from '../easing'
import type { MotionEffect } from '../registry'
import { r3 } from './units'

const SPRING = SPRINGS['spring-bouncy']

export const squashPop: MotionEffect = {
  id: 'squash-pop',
  kind: 'entrance',
  duration: springDuration(SPRING),
  // the spring is the effect: time runs linearly into it
  easing: 'linear',
  params: { k: 0.08 },
  sample: (p, ctx) => {
    if (p >= 1) return { opacity: 1, scale: 1, stretch: 1 }
    const s = (Math.max(0, p) * springDuration(SPRING)) / 1000
    const h = 0.002
    // the spring's speed in its own time (sizes per 1/ω s)
    const v =
      (springAt(SPRING, s + h) - springAt(SPRING, Math.max(0, s - h))) /
      (s + h - Math.max(0, s - h))
    return {
      opacity: r3(Math.min(1, p * 8)),
      scale: r3(Math.max(0, springAt(SPRING, s))),
      stretch: r3(1 + (3 * Number(ctx.params.k) * v) / SPRING.omega),
    }
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
