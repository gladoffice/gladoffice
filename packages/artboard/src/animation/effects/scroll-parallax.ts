// SPDX-License-Identifier: Apache-2.0
// Scroll parallax (docs/spec/motion.md, 6.3): on a website, an element moves by its depth
// as its section passes through the viewport; a far picture pans inside its own frame, which
// clips it (2.4, Inside the frame): its picture part moves, its box stays.
import { panInFrame } from '../depth'
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect } from '../registry'

/** the move at scroll progress `p` (0: the section enters at the bottom, 1: it leaves at the top) */
function parallaxOffset(p: number, ctx: EffectContext): number {
  const range = Number(ctx.params.range) * (ctx.page.width / 1440)
  return -(p - 0.5) * (ctx.depth ?? 0) * Number(ctx.params.strength) * range
}

/** a far picture: it pans inside its frame */
const inFrame = (ctx: EffectContext) =>
  !!panInFrame({ ...ctx.box, type: ctx.type }, ctx.depth, 0, 0)

export const scrollParallax: MotionEffect = {
  id: 'scroll-parallax',
  kind: 'scroll',
  // a nominal run: scroll progress 0–1 maps onto it
  duration: 1000,
  easing: 'linear',
  // 120 px at 1440 px wide, scaled with the page; depth × 0.3 (a ground picture moves 36 px)
  params: { range: 120, strength: 0.3 },
  keyframes: (ctx) =>
    ctx.depth && !inFrame(ctx)
      ? [0, 0.5, 1].map((o) => ({ o, x: 0, y: parallaxOffset(o, ctx) }))
      : [],
  parts: (ctx): Record<string, MotionKeyframe[]> =>
    ctx.depth && inFrame(ctx)
      ? {
          picture: [0, 0.5, 1].map((o) => ({
            o,
            ...panInFrame({ ...ctx.box, type: ctx.type }, ctx.depth, 0, parallaxOffset(o, ctx))!,
          })),
        }
      : {},
  reduced: 'none',
  // websites only: a slide is still
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
