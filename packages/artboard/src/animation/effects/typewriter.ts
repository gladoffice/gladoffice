// SPDX-License-Identifier: Apache-2.0
// Typewriter (docs/spec/motion.md, 2.1 and 9.9): the text is uncovered in one step per
// character (4 to 80 steps). With `caret`, graphemes appear one by one with a blinking
// caret after the last, typing ending 400 ms before the effect. PowerPoint plays a wipe.
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'

/** ms the caret stays after the last grapheme */
const CARET_TAIL = 400

export const typewriter: MotionEffect = {
  id: 'typewriter',
  kind: 'entrance',
  duration: 1200,
  easing: ({ text, params }) =>
    params.caret === true
      ? 'linear'
      : `steps(${Math.max(4, Math.min(80, (text ?? '').replace(/\n/g, '').length))},end)`,
  params: { caret: false },
  keyframes: ({ params }) =>
    params.caret === true
      ? []
      : [
          { o: 0, inset: [0, 100, 0, 0] },
          { o: 1, inset: [0, 0, 0, 0] },
        ],
  runtime: ({ params, text, duration }) => {
    if (params.caret !== true) return {}
    const n = animatedSegments(text ?? '', 'grapheme').length
    const typing = Math.max(1, duration - CARET_TAIL)
    const st = n ? typing / n : typing
    return {
      seg: {
        by: 'grapheme',
        n,
        kf: [
          { o: 0, opacity: 0 },
          { o: 1, opacity: 1 },
        ],
        e: 'steps(1,end)',
        st,
        d: st,
        caret: true,
      },
    }
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
