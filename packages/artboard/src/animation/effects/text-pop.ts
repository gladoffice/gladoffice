// SPDX-License-Identifier: Apache-2.0
// Text pop (docs/spec/motion.md, 2.3 and 9.9): words (or graphemes) pop up with a springy
// scale, each slightly later.
import type { MotionEffect } from '../registry'
import { lossy, num, segmentCount, segmentKeyframes } from './kit'

export const textPop: MotionEffect = {
  id: 'text-pop',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  params: { from: 0.6 },
  runtime: (ctx) => {
    const by = ctx.split ?? 'word'
    const n = segmentCount(ctx, by)
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...segmentKeyframes(
          [
            { o: 0, opacity: 0, scale: num(ctx.params.from, 0.6) },
            { o: 0.25, opacity: 1 },
            { o: 1, scale: 1 },
          ],
          ctx.easing ?? 'spring-bouncy',
        ),
        st: by === 'grapheme' ? 24 : 50,
        m: 0.5,
      },
    }
  },
  reduced: 'fade',
  pptx: lossy('zoom'),
  video: 'exact',
}
