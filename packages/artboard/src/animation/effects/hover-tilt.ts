// SPDX-License-Identifier: Apache-2.0
// Hover tilt (docs/spec/motion.md, 6.2 and 9.11): a card tilts up to `angle` degrees towards
// the pointer, in perspective, with the sheen band coming a third of the way in; keyboard
// focus tilts it towards its top edge. hooks.ts turns it with each pointer move.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { num } from './kit'

export const hoverTilt: MotionEffect = {
  id: 'hover-tilt',
  kind: 'hover',
  duration: 160,
  easing: 'settle',
  params: { angle: 4, sheen: true },
  // batch 2's turn in perspective (rx, ry), closer than its 1600 px
  keyframes: (ctx) => [
    { o: 0, rx: 0, ry: 0, pz: 800 },
    { o: 1, rx: num(ctx.params.angle, 4), ry: 0, pz: 800 },
  ],
  parts: (ctx): Record<string, MotionKeyframe[]> =>
    ctx.params.sheen
      ? {
          sheen: [
            { o: 0, xp: -100 },
            { o: 1, xp: -66 },
          ],
        }
      : {},
  reduced: 'none',
  pptx: null,
  video: 'the element at rest (a video has no pointer)',
}
