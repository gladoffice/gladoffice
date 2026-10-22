// SPDX-License-Identifier: Apache-2.0
// The layers of a parallax push (docs/spec/motion.md, 2.11 and 9.7): while the new page
// pushes in (effects/transitions.ts), each element off the page plane travels at a speed by
// its depth, far 0.6×, near 1.25×: on top of the page, it starts `(speed − 1) × width` away.
// Far pictures pan inside their own frame, at most a tenth of their width at depth −1 (a
// twentieth at −0.5), so the zoom that keeps the frame covered stays within 1.2×.
import { cover } from '../depth'
import type { MotionEffect } from '../registry'
import { r3 } from './units'

/** how fast a layer travels against the page plane */
export const layerSpeed = (depth: number) => (depth < 0 ? 1 + 0.4 * depth : 1 + 0.25 * depth)

export const parallaxPush: MotionEffect = {
  id: 'parallax-push',
  kind: 'camera',
  duration: 1000,
  easing: 'glide',
  keyframes: (ctx) => {
    if (!ctx.depth) return []
    const el = { ...ctx.box, type: ctx.type }
    let x = r3((layerSpeed(ctx.depth) - 1) * ctx.page.width)
    // a picture that pans in its frame: 40 % of the page would zoom it 1.8×
    if (cover(el, ctx.depth, x, 0).scale)
      x = r3(Math.max(x, 0.1 * ctx.depth * Math.max(1, ctx.box.width)))
    return [
      { o: 0, x, y: 0, ...cover(el, ctx.depth, x, 0) },
      { o: 1, x: 0, y: 0, ...cover(el, ctx.depth, 0, 0) },
    ]
  },
  reduced: 'none',
  // the transition is written as a push (transitions.ts)
  pptx: null,
  video: 'exact',
}
