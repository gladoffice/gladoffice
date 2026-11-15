// SPDX-License-Identifier: Apache-2.0
// Text pop (docs/spec/motion.md, 2.3 and 9.9): words (or graphemes) pop up with a springy
// scale, each slightly later. Its stagger, distance and starting blur are parameters (9.35).
import type { EffectContext, MotionEffect } from '../registry'
import { lossy, num, segmentCount, segmentKeyframes, textParams } from './kit'

/** the stagger's default (ms): it depends on the split, 24 by grapheme, else 50 */
export const popStagger = (by: EffectContext['split']) => (by === 'grapheme' ? 24 : 50)

export const textPop: MotionEffect = {
  id: 'text-pop',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  params: { from: 0.6, distance: 0, blur: 0 },
  runtime: (ctx) => {
    const by = ctx.split ?? 'word'
    const n = segmentCount(ctx, by)
    const { stagger, distance, blur } = textParams(ctx, {
      stagger: popStagger(by),
      distance: 0,
      blur: 0,
    })
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            {
              o: 0,
              opacity: 0,
              scale: num(ctx.params.from, 0.6),
              ...(distance ? { yp: distance } : {}),
              ...(blur ? { blur } : {}),
            },
            { o: 0.25, opacity: 1 },
            { o: 1, scale: 1, ...(distance ? { yp: 0 } : {}), ...(blur ? { blur: 0 } : {}) },
          ],
          ctx.easing ?? 'spring-bouncy',
        ),
        st: stagger,
        m: 0.5,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('zoom'),
  video: 'exact',
}
