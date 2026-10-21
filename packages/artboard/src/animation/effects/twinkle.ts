// SPDX-License-Identifier: Apache-2.0
// Twinkle (docs/spec/motion.md, 2.9): a loop; the element dims and shrinks briefly, then
// shines, on a phase of its own from its seed.
import type { MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import { periodic, round } from './kit-b2'

export const twinkle: MotionEffect = {
  id: 'twinkle',
  kind: 'loop',
  duration: 2400,
  easing: 'linear',
  params: { amount: 0.4 },
  keyframes: ({ params, seed }) => {
    const amount = Math.min(1, Math.max(0, Number(params.amount) || 0))
    return periodic(24, mulberry32(seed)(), (u) => {
      // a brief dip around the middle of the period
      const dip = ((1 - Math.cos(2 * Math.PI * u)) / 2) ** 3
      return { opacity: round(1 - amount * dip, 1e4), scale: round(1 - 0.5 * amount * dip, 1e4) }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
