// SPDX-License-Identifier: Apache-2.0
// Text blur (docs/spec/motion.md, 2.3 and 9.9): words come into focus one after another;
// a word's run is short enough that at most twelve are blurred at once.
import type { MotionEffect } from '../registry'
import { lossy, num, segmentCount, segmentKeyframes } from './kit'

export const textBlur: MotionEffect = {
  id: 'text-blur',
  kind: 'entrance',
  duration: 600,
  easing: 'linear',
  params: { blur: 10 },
  runtime: (ctx) => {
    const by = ctx.split ?? 'word'
    const n = segmentCount(ctx, by)
    const blur = Math.min(16, num(ctx.params.blur, 10))
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            { o: 0, opacity: 0, blur },
            { o: 1, opacity: 1, blur: 0 },
          ],
          ctx.easing ?? 'settle',
        ),
        st: by === 'grapheme' ? 24 : 60,
        m: 0.2,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'blur costs about three times a frame',
}
