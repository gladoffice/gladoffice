// SPDX-License-Identifier: Apache-2.0
// Tape (docs/spec/motion.md, 2.7): the element drops a little on twos with a seeded turn,
// then the renderer's tape strips (MotionParts) slap onto its corners.
import { easing } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { pageUnit, r3 } from './units'

const settle = easing('settle')

export const tape: MotionEffect = {
  id: 'tape',
  kind: 'entrance',
  duration: 700,
  // each frame holds for 1/12 s (timeline.ts samples it on twos)
  easing: 'linear',
  fps: 12,
  // the tape's colour, at 60 % (the renderer draws it): a kraft tone that shows on cream
  // paper as on white (9.26)
  params: { color: '#c9b07a' },
  sample: (q, ctx) => {
    const k = 1 - settle(Math.min(1, q / 0.6))
    const turn = (mulberry32(ctx.seed)() * 2 - 1) * 2.5
    return {
      opacity: r3(Math.min(1, q * 5)),
      y: r3(-18 * pageUnit(ctx.page) * k),
      rotate: r3(turn * k),
    }
  },
  parts: () => ({
    tape: [
      { o: 0, opacity: 0, scale: 1.25 },
      { o: 0.6, opacity: 0, scale: 1.25 },
      { o: 0.72, opacity: 1, scale: 0.97 },
      { o: 1, opacity: 1, scale: 1 },
    ],
  }),
  reduced: 'fade',
  // the tape strips are left out
  pptx: { effect: 'fade', lossy: true },
  video: 'exact',
}
