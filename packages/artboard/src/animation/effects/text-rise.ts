// SPDX-License-Identifier: Apache-2.0
// Text rise (docs/spec/motion.md, 2.3 and 9.9): each line (or word, or grapheme) rises
// from behind its baseline, as if pushed up from under the page.
import type { MotionEffect } from '../registry'
import { lossy, segmentCount, segmentKeyframes } from './kit'

export const textRise: MotionEffect = {
  id: 'text-rise',
  kind: 'entrance',
  duration: 800,
  easing: 'linear',
  runtime: (ctx) => {
    const by = ctx.split ?? 'line'
    const n = segmentCount(ctx, by)
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            { o: 0, yp: 115 },
            { o: 1, yp: 0 },
          ],
          ctx.easing ?? 'reveal',
        ),
        st: by === 'line' ? 90 : by === 'word' ? 60 : 24,
        m: 0.6,
        c: true,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact',
}
