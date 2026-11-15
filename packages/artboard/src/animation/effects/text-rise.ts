// SPDX-License-Identifier: Apache-2.0
// Text rise (docs/spec/motion.md, 2.3 and 9.9): each line (or word, or grapheme) rises
// from behind its baseline, as if pushed up from under the page. Its stagger, distance and
// starting blur are parameters (9.35).
import type { EffectContext, MotionEffect } from '../registry'
import { lossy, segmentCount, segmentKeyframes, textParams } from './kit'

/** the split it plays by when the step has none */
const BY = 'line'

/** the stagger's default (ms): it depends on the split, 90 by line, 60 by word, 24 by grapheme */
export const riseStagger = (by: EffectContext['split'] = BY) =>
  by === 'line' ? 90 : by === 'word' ? 60 : 24

export const textRise: MotionEffect = {
  id: 'text-rise',
  kind: 'entrance',
  duration: 800,
  easing: 'linear',
  params: { distance: 115, blur: 0 },
  runtime: (ctx) => {
    const by = ctx.split ?? BY
    const n = segmentCount(ctx, by)
    const { stagger, distance, blur } = textParams(ctx, {
      stagger: riseStagger(by),
      distance: 115,
      blur: 0,
    })
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            { o: 0, yp: distance, ...(blur ? { blur } : {}) },
            { o: 1, yp: 0, ...(blur ? { blur: 0 } : {}) },
          ],
          ctx.easing ?? 'reveal',
        ),
        st: stagger,
        m: 0.6,
        c: true,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact',
}
