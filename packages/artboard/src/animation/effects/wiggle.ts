// SPDX-License-Identifier: Apache-2.0
// Wiggle (docs/spec/motion.md, 2.8 and 9.18): two quick turns, `angle` to a seeded side and
// as far to the other, then back to rest. As a loop it wiggles at the start of each period
// (600 ms) and rests for the rest of it.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { r3 } from './units'

/** how long one wiggle takes, ms */
const WIGGLE = 600

export const wiggle: MotionEffect = {
  id: 'wiggle',
  kind: 'emphasis',
  duration: WIGGLE,
  easing: 'ease-in-out',
  params: { angle: 3 },
  keyframes: ({ params, seed, loop, duration }) => {
    const a = Math.min(30, Math.abs(num(params.angle, 3)))
    const side = mulberry32(seed)() < 0.5 ? -1 : 1
    const end = loop ? r3(Math.min(1, WIGGLE / Math.max(1, duration))) : 1
    return [
      { o: 0, rotate: 0 },
      { o: r3(0.25 * end), rotate: side * a },
      { o: r3(0.65 * end), rotate: -side * a },
      { o: end, rotate: 0 },
      ...(end < 1 ? [{ o: 1, rotate: 0 }] : []),
    ]
  },
  reduced: 'none',
  pptx: lossy('teeter'),
  video: 'exact',
}
