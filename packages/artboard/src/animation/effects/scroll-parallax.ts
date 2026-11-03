// SPDX-License-Identifier: Apache-2.0
// Scroll parallax (docs/spec/motion.md, 6.3): on a website, an element moves at its depth ×
// strength of the scroll as its section passes through the viewport; a far picture pans
// inside its own frame, which clips it (2.4, Inside the frame): its picture part moves, its
// box stays, scaled once for the whole passage so it never zooms while it pans.
import { panInFrame } from '../depth'
import type { MotionKeyframe } from '../frame'
import { PARALLAX_STRENGTH, parallaxMove } from '../parallax-rate.mjs'
import type { EffectContext, MotionEffect } from '../registry'

/** a far picture: it pans inside its frame */
const inFrame = (ctx: EffectContext) =>
  !!panInFrame({ ...ctx.box, type: ctx.type }, ctx.depth, 0, 0)

/** page px the element travels over its band's passage (none without a depth) */
function travel(ctx: EffectContext): number {
  // outside a timeline (a sample) the band is the element's own box, with room to move
  const band = ctx.band ?? { height: ctx.box.height, up: Infinity, down: Infinity }
  return parallaxMove({
    depth: ctx.depth,
    strength: Number(ctx.params.strength),
    height: ctx.box.height,
    band,
    pageWidth: ctx.page.width,
    inFrame: inFrame(ctx),
  }).travel
}

/** the move at scroll progress `p` (0: the section enters at the bottom, 1: it leaves at the top) */
const offset = (p: number, ctx: EffectContext, t: number) =>
  -(p - 0.5) * Math.sign(ctx.depth ?? 0) * t || 0

export const scrollParallax: MotionEffect = {
  id: 'scroll-parallax',
  kind: 'scroll',
  // a nominal run: scroll progress 0–1 maps onto it
  duration: 1000,
  easing: 'linear',
  // a ground picture (depth −1) at 0.3 of the scroll, a large picture (−0.5) at 0.15
  params: { strength: PARALLAX_STRENGTH },
  keyframes: (ctx) => {
    if (!ctx.depth || inFrame(ctx)) return []
    const t = travel(ctx)
    return t ? [0, 0.5, 1].map((o) => ({ o, x: 0, y: offset(o, ctx, t) })) : []
  },
  parts: (ctx): Record<string, MotionKeyframe[]> => {
    if (!ctx.depth || !inFrame(ctx)) return {}
    const t = travel(ctx)
    if (!t) return {}
    const box = { ...ctx.box, type: ctx.type }
    // one scale for the passage: the cover of the furthest move
    const { scale } = panInFrame(box, ctx.depth, 0, t / 2)!
    return {
      picture: [0, 0.5, 1].map((o) => ({
        o,
        ...panInFrame(box, ctx.depth, 0, offset(o, ctx, t))!,
        scale,
      })),
    }
  },
  reduced: 'none',
  // websites only: a slide is still
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
