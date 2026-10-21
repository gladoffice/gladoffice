// SPDX-License-Identifier: Apache-2.0
// Colour in (docs/spec/motion.md, 2.4 and 9.9): from grey (or sepia) to full colour; with
// `flood`, the colour floods in from the left or the centre under a grey backdrop filter
// that draws back.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const colourIn: MotionEffect = {
  id: 'colour-in',
  kind: 'entrance',
  duration: 1200,
  easing: 'settle',
  params: { from: 'grayscale', flood: 'none' },
  keyframes: ({ params }) => {
    if (params.flood === 'left' || params.flood === 'centre')
      return [
        { o: 0, opacity: 0 },
        { o: 0.2, opacity: 1 },
      ]
    const grey = params.from === 'sepia' ? { sepia: 1 } : { gray: 1 }
    return [
      { o: 0, opacity: 0, ...grey },
      { o: 0.2, opacity: 1 },
      { o: 1, ...(params.from === 'sepia' ? { sepia: 0 } : { gray: 0 }) },
    ]
  },
  runtime: ({ params, easing }) => {
    if (params.flood !== 'left' && params.flood !== 'centre') return {}
    const filter = params.from === 'sepia' ? 'sepia(1)' : 'grayscale(1)'
    const e = cssEasing(easing ?? 'settle') ?? 'linear'
    // a hole in the grey: from nothing to past the corners
    const hole = (k: number) => {
      const a = 50 - k
      const b = 50 + k
      return `polygon(evenodd,0% 0%,100% 0%,100% 100%,0% 100%,0% 0%,${a}% ${a}%,${b}% ${a}%,${b}% ${b}%,${a}% ${b}%,${a}% ${a}%)`
    }
    return {
      ov: [
        {
          st: `inset:0;backdrop-filter:${filter};-webkit-backdrop-filter:${filter}`,
          kf:
            params.flood === 'left'
              ? [
                  { offset: 0, clipPath: 'inset(0 0 0 0%)', easing: e },
                  { offset: 1, clipPath: 'inset(0 0 0 100%)' },
                ]
              : [
                  { offset: 0, clipPath: hole(0), easing: e },
                  { offset: 1, clipPath: hole(51) },
                ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
