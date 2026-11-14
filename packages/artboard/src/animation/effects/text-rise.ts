// SPDX-License-Identifier: Apache-2.0
// Text rise (docs/spec/motion.md, 2.3 and 9.9): each line (or word, or grapheme) rises
// from behind its baseline, as if pushed up from under the page. Its stagger, distance and
// starting blur are parameters (9.35).
import type { MotionEffect } from '../registry'
import { lossy, segmentCount, segmentKeyframes, textParams } from './kit'

export const textRise: MotionEffect = {
  id: 'text-rise',
  kind: 'entrance',
  duration: 800,
  easing: 'linear',
  // the stagger's default depends on the split: 90 by line, 60 by word, 24 by grapheme
  params: { distance: 115, blur: 0 },
  runtime: (ctx) => {
    const by = ctx.split ?? 'line'
    const n = segmentCount(ctx, by)
    const { stagger, distance, blur } = textParams(ctx, {
      stagger: by === 'line' ? 90 : by === 'word' ? 60 : 24,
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
