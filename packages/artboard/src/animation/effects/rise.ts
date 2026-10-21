// SPDX-License-Identifier: Apache-2.0
// Rise (docs/spec/motion.md, 2.2): fades in while rising a short way, the calm default.
import type { MotionEffect } from '../registry'
import { pageUnit, r3 } from './units'

export const rise: MotionEffect = {
  id: 'rise',
  kind: 'entrance',
  duration: 560,
  easing: 'settle',
  // px at a 1080 px short side (2.2 % of a 1080p page's height)
  params: { distance: 24 },
  keyframes: (ctx) => [
    { o: 0, opacity: 0, y: r3(Number(ctx.params.distance) * pageUnit(ctx.page)) },
  ],
  reduced: 'fade',
  // PowerPoint's Float In is not written yet (9.4)
  pptx: { effect: 'fade', lossy: true },
  video: 'exact',
}
