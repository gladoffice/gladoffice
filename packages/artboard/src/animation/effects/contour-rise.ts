// SPDX-License-Identifier: Apache-2.0
// Contour rise (docs/spec/motion.md, 9.38): a map's levels appear one above another. On a
// group each contour draws on, the outermost (the lowest) first; a lone stroke draws on; a
// picture arrives level by level through a mask.
import type { EffectContext, Member, MotionEffect } from '../registry'
import { drawOn } from './draw-on'
import { num } from './kit'
import { contourMask } from './signature-masks'
import { stroked } from './units'

/** it has a stroke of its own to draw */
const lined = (ctx: EffectContext) => stroked(ctx) && !ctx.bare

export const contourRise: MotionEffect = {
  ...contourMask,
  easing: (ctx) => (lined(ctx) ? 'glide' : 'steps(1,end)'),
  params: { stagger: 120, fill: 200 },
  keyframes: (ctx) => (ctx.kids || lined(ctx) ? [] : contourMask.keyframes!(ctx)),
  parts: (ctx) => (ctx.kids || !lined(ctx) ? {} : drawOn.parts!(ctx)),
  runtime: (ctx) => (ctx.kids || lined(ctx) ? {} : contourMask.runtime!(ctx)),
  members: ({ kids = [], params, duration }) => {
    const last = Math.max(1, kids.length - 1)
    const st = Math.min(Math.max(0, num(params.stagger, 120)), (0.7 * duration) / last)
    return kids
      .map((k, index) => ({
        index,
        area: k.width * k.height,
        line: k.length !== undefined && !k.bare,
      }))
      .sort((a, b) => b.area - a.area)
      .map(({ index, line }, i): Member => ({
        index,
        at: i * st,
        duration: duration - (kids.length - 1) * st,
        effect: line ? 'draw-on' : 'fade',
      }))
  },
}
