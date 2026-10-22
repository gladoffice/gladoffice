// SPDX-License-Identifier: Apache-2.0
// Blink (docs/spec/motion.md, 2.3 H): on and off, era-true, `rate` times a second (at
// most 3, flash-safe); on at rest and when it stops. A loop.
import type { MotionEffect } from '../registry'
import { clamp, STOP } from './humour'

export const blink: MotionEffect = {
  id: 'blink',
  kind: 'loop',
  duration: 1000,
  easing: 'steps(1,end)',
  params: { rate: 1, stop: STOP },
  keyframes: ({ params, duration }) => {
    const rate = clamp(Number(params.rate), 0.1, 3)
    // whole blinks a period, never more than three a second (a period under 1/3 s: none)
    const n = Math.min(
      Math.max(1, Math.floor((rate * duration) / 1000)),
      Math.floor((3 * duration) / 1000),
    )
    return Array.from({ length: n }, (_, i) => [
      { o: i / n, opacity: 1 },
      { o: (i + 0.5) / n, opacity: 0 },
    ]).flat()
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
