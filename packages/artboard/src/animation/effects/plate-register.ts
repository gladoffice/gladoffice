// SPDX-License-Identifier: Apache-2.0
// Plate register (docs/spec/motion.md, 2.7 and 9.7): tinted copies of the element, its
// colour plates, arrive misregistered (12–24 px in seeded directions, multiplied), slide
// into register with a last 1 px drift, and fade as the element prints under them.
import { cssEasing } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** each plate's tint over the copy: cyan, fluorescent pink, yellow */
const TINTS = [
  'sepia(1) saturate(5) hue-rotate(150deg)',
  'sepia(1) saturate(6) hue-rotate(-40deg)',
  'sepia(1) saturate(4) hue-rotate(10deg)',
]

export const plateRegister: MotionEffect = {
  id: 'plate-register',
  kind: 'entrance',
  duration: 1100,
  easing: 'settle',
  params: { plates: 2 },
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.55, opacity: 1 },
  ],
  pieces: ({ params, seed, easing }) => {
    const rand = mulberry32(seed)
    const n = Math.max(1, Math.min(3, Math.round(num(params.plates, 2))))
    const e = cssEasing(easing ?? 'settle') ?? 'linear'
    return {
      ov: Array.from({ length: n }, (_, i) => {
        const angle = rand() * Math.PI * 2
        const dist = 12 + rand() * 12
        const x = Math.round(Math.cos(angle) * dist)
        const y = Math.round(Math.sin(angle) * dist)
        return {
          st: `inset:0;mix-blend-mode:multiply;filter:${TINTS[i]}`,
          clone: true as const,
          kf: [
            { offset: 0, transform: `translate(${x}px,${y}px)`, opacity: 0.9, easing: e },
            {
              offset: 0.8,
              transform: `translate(${Math.sign(x)}px,${Math.sign(y)}px)`,
              opacity: 0.6,
            },
            { offset: 1, transform: 'translate(0px,0px)', opacity: 0 },
          ],
        }
      }),
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
