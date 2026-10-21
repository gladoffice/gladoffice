// SPDX-License-Identifier: Apache-2.0
// Parts reveal (docs/spec/motion.md, 2.7 and 9.9): the element's parts (a group's children,
// else an inline SVG's drawn children) appear back to front, 300 ms each, `stagger` apart
// within the run; `as: stamp` lands each from above with a turn.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const partsReveal: MotionEffect = {
  id: 'parts-reveal',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  params: { as: 'scale-in', stagger: 40 },
  runtime: ({ params }) => ({
    seg: {
      by: 'parts',
      kf:
        params.as === 'stamp'
          ? [
              { o: 0, opacity: 0, scale: 1.3, rotate: -6 },
              { o: 0.4, opacity: 1, scale: 1, rotate: 0 },
              { o: 1, opacity: 1, scale: 1, rotate: 0 },
            ]
          : [
              { o: 0, opacity: 0, scale: 0.6 },
              { o: 0.5, opacity: 1 },
              { o: 1, opacity: 1, scale: 1 },
            ],
      e: cssEasing(params.as === 'stamp' ? 'overshoot' : 'settle')!,
      st: num(params.stagger, 40),
      d: 300,
    },
  }),
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
