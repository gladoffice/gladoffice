// SPDX-License-Identifier: Apache-2.0
// Sheen (docs/spec/motion.md, 2.8): a light band (MotionParts) sweeps across the element
// once in 900 ms; as a loop, once every period. At rest the band is outside the element.
import type { MotionEffect } from '../registry'
import { r3 } from './units'

export const sheen: MotionEffect = {
  id: 'sheen',
  kind: 'emphasis',
  duration: 900,
  easing: 'ease-in-out',
  // `band`: the band's width as a share of the element's; `angle` in degrees
  params: { angle: 25, band: 0.14 },
  parts: (ctx) => {
    const end = r3(Math.min(1, 900 / Math.max(1, ctx.duration)))
    return {
      sheen: [{ o: 0, xp: -100 }, { o: end, xp: 100 }, ...(end < 1 ? [{ o: 1, xp: 100 }] : [])],
    }
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
