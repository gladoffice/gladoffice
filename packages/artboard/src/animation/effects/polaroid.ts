// SPDX-License-Identifier: Apache-2.0
// Polaroid (docs/spec/motion.md, 2.4 and 9.9): the instant photo drops in with a small
// seeded turn, then its picture develops from milky grey-green to full colour. The frame is
// the template's own: the effect adds none, so the still page is the final state.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const polaroid: MotionEffect = {
  id: 'polaroid',
  kind: 'entrance',
  duration: 1600,
  easing: 'settle',
  keyframes: ({ seed, duration }) => {
    const turn = (mulberry32(seed)() < 0.5 ? -1 : 1) * 3
    // the drop takes 500 ms of the run
    const drop = Math.min(0.6, 500 / Math.max(1, duration))
    return [
      {
        o: 0,
        opacity: 0,
        y: -40,
        rotate: turn,
        sepia: 0.4,
        saturate: 0.35,
        bright: 1.25,
        contrast: 0.7,
        hue: 40,
      },
      { o: drop, opacity: 1, y: 0, rotate: 0 },
      { o: 1, sepia: 0, saturate: 1, bright: 1, contrast: 1, hue: 0 },
    ]
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
