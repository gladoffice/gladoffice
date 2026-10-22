// SPDX-License-Identifier: Apache-2.0
// Sticky stack (docs/spec/motion.md, 6.4 and 9.11): each card sticks below the one before
// and the next slides over it; while the next comes in, the covered card shrinks to
// `scale` and darkens by `dim` (these keyframes; the sticking is scroll.ts).
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './units'

export const stickyStack: MotionEffect = {
  id: 'sticky-stack',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  // `gap`: px at 1440 wide between the cards' sticking places
  params: { gap: 40, scale: 0.96, dim: 0.08 },
  keyframes: (ctx) => [
    { o: 0, scale: 1, bright: 1 },
    { o: 1, scale: num(ctx.params.scale, 0.96), bright: r3(1 - num(ctx.params.dim, 0.08)) },
  ],
  reduced: 'none',
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
