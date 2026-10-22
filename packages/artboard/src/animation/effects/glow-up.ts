// SPDX-License-Identifier: Apache-2.0
// Glow up (docs/spec/motion.md, 2.8 and 9.18): brightness steps up to 1 + 0.15 × `level`
// with a glow of 4 × `level` px in the element's colour, holds and settles back; galaxy-brain
// panels each take the next level.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { r3 } from './units'

export const glowUp: MotionEffect = {
  id: 'glow-up',
  kind: 'emphasis',
  duration: 500,
  easing: 'settle',
  params: { level: 1 },
  keyframes: ({ params }) => {
    const level = Math.min(4, Math.max(1, Math.round(num(params.level, 1))))
    const lit = { bright: r3(1 + 0.15 * level), glow: 4 * level }
    return [
      { o: 0, bright: 1, glow: 0 },
      { o: 0.2, ...lit },
      { o: 0.7, ...lit },
      { o: 1, bright: 1, glow: 0 },
    ]
  },
  reduced: 'none',
  pptx: lossy('pulse'),
  video: 'exact',
}
