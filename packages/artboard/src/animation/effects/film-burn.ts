// SPDX-License-Identifier: Apache-2.0
// Film burn (docs/spec/motion.md, 2.11 and 9.12), the element's form: it comes from
// overexposed and warm to its own colours while a warm light leak (a screen-blended
// overlay from a seeded side) blooms over it and fades. The page transition of the same
// name is in transitions-b3.ts.
import { cssEasing } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const filmBurn: MotionEffect = {
  id: 'film-burn',
  kind: 'entrance',
  duration: 1200,
  easing: 'settle',
  keyframes: () => [
    { o: 0, opacity: 0, bright: 2.6, sepia: 0.6, saturate: 1.5 },
    { o: 0.3, opacity: 1 },
    { o: 1, bright: 1, sepia: 0, saturate: 1 },
  ],
  runtime: ({ seed }) => {
    const rand = mulberry32(seed)
    // the leak comes in from a seeded side and drifts across
    const [x0, y0] = [rand() < 0.5 ? 0 : 100, 20 + 60 * rand()]
    const x1 = 100 - x0
    return {
      ov: [
        {
          st:
            'inset:0;mix-blend-mode:screen;background-repeat:no-repeat;background-size:160% 160%;' +
            'background-image:radial-gradient(closest-side,rgba(255,170,60,.9),rgba(255,70,20,.55) 45%,transparent)',
          kf: [
            {
              offset: 0,
              opacity: 0,
              backgroundPosition: `${x0}% ${y0}%`,
              easing: cssEasing('glide')!,
            },
            { offset: 0.3, opacity: 0.9 },
            { offset: 1, opacity: 0, backgroundPosition: `${x1}% ${100 - y0}%` },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact; the leak is an overlay (not in the sampler yet, 9.9)',
}
