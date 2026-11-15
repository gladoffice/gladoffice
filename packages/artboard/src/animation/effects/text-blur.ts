// SPDX-License-Identifier: Apache-2.0
// Text blur (docs/spec/motion.md, 2.3 and 9.9): words come into focus one after another;
// a word's run is short enough that at most twelve are blurred at once. Its stagger,
// distance and blur are parameters (9.35).
import type { EffectContext, MotionEffect } from '../registry'
import { lossy, segmentCount, segmentKeyframes, textParams } from './kit'

/** the stagger's default (ms): it depends on the split, 24 by grapheme, else 60 */
export const blurStagger = (by: EffectContext['split']) => (by === 'grapheme' ? 24 : 60)

export const textBlur: MotionEffect = {
  id: 'text-blur',
  kind: 'entrance',
  duration: 600,
  easing: 'linear',
  params: { blur: 10, distance: 0 },
  runtime: (ctx) => {
    const by = ctx.split ?? 'word'
    const n = segmentCount(ctx, by)
    const { stagger, distance, blur } = textParams(ctx, {
      stagger: blurStagger(by),
      distance: 0,
      blur: 10,
    })
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            { o: 0, opacity: 0, blur, ...(distance ? { yp: distance } : {}) },
            { o: 1, opacity: 1, blur: 0, ...(distance ? { yp: 0 } : {}) },
          ],
          ctx.easing ?? 'settle',
        ),
        st: stagger,
        m: 0.2,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'blur costs about three times a frame',
}
