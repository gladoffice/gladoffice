// SPDX-License-Identifier: Apache-2.0
// Track in (docs/spec/motion.md, 2.3 and 9.9): the letter spacing closes from `from` em
// wider to the text's own while it fades in, as display type set by hand.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const trackIn: MotionEffect = {
  id: 'track-in',
  kind: 'entrance',
  duration: 900,
  easing: 'settle',
  params: { from: 0.3 },
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.6, opacity: 1 },
  ],
  runtime: ({ params, easing }) => ({
    sty: {
      p: 'letterSpacing',
      add: num(params.from, 0.3),
      e: cssEasing(easing ?? 'settle') ?? 'linear',
    },
  }),
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
