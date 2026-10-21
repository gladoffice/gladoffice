// SPDX-License-Identifier: Apache-2.0
// Horizontal scroll (docs/spec/motion.md, 6.7 and 9.10): a track wider than the page
// slides left by its overflow while its band is pinned, one px a px of scroll.
import type { EffectContext, MotionEffect } from '../registry'
import { r3 } from './units'

/** how far the track slides: its right edge to the page's width less its left margin */
export const trackOverflow = (ctx: Pick<EffectContext, 'box' | 'page'>) =>
  r3(Math.max(0, ctx.box.x + ctx.box.width - (ctx.page.width - ctx.box.x)))

export const hScroll: MotionEffect = {
  id: 'h-scroll',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  keyframes: (ctx) => {
    const d = trackOverflow(ctx)
    return d
      ? [
          { o: 0, x: 0 },
          { o: 1, x: -d },
        ]
      : []
  },
  reduced: 'none',
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
