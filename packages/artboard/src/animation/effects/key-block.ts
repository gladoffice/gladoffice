// SPDX-License-Identifier: Apache-2.0
// Key block (docs/spec/motion.md, 2.7 and 9.17): a woodblock print in register. The black
// key block prints first (grey, high contrast, bright: the line only) over 30 % of the
// run; then `blocks` colour blocks print in turn, each landing a little misregistered
// (seeded plates) and sliding into register while the colour, contrast and brightness step
// back to the element's own.
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { r2 } from './kit-sig'

/** the key block's look: the line only */
const KEY = { gray: 1, contrast: 5, bright: 1.5 }

export const keyBlock: MotionEffect = {
  id: 'key-block',
  kind: 'entrance',
  duration: 1800,
  easing: 'settle',
  params: { blocks: 3 },
  keyframes: ({ params, seed }) => {
    const B = Math.max(1, Math.min(5, Math.round(num(params.blocks, 3))))
    const rand = mulberry32(seed)
    const kf: MotionKeyframe[] = [
      { o: 0, opacity: 0, ...KEY, plates: [0, 0] },
      { o: 0.12, opacity: 1 },
      { o: 0.3, ...KEY, plates: [0, 0] },
    ]
    for (let i = 1; i <= B; i++) {
      const a = 0.3 + (0.7 * (i - 1)) / B
      const b = 0.3 + (0.7 * i) / B
      const angle = rand() * Math.PI * 2
      const dist = 6 + rand() * 8
      // the block lands misregistered, then slides into register
      const k = i / B
      kf.push(
        {
          o: r2((a + 0.01) * 100) / 100,
          plates: [r2(Math.cos(angle) * dist), r2(Math.sin(angle) * dist)],
        },
        {
          o: r2(b * 100) / 100,
          plates: [0, 0],
          gray: r2(1 - k),
          contrast: r2(5 - 4 * k),
          bright: r2(1.5 - 0.5 * k),
        },
      )
    }
    return kf
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
