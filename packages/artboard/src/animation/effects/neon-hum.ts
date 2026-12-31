// SPDX-License-Identifier: Apache-2.0
// Neon hum (docs/spec/motion.md, 9.38): a lit tube at rest, its glow breathing about every
// two seconds, with one seeded double flicker a period.
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './units'

export const neonHum: MotionEffect = {
  id: 'neon-hum',
  kind: 'loop',
  duration: 8000,
  easing: 'ease-in-out',
  params: { glow: 5 },
  keyframes: ({ params, seed, duration }) => {
    const D = Math.max(1000, duration)
    const glow = Math.min(30, Math.max(0, num(params.glow, 5)))
    const half = Math.max(1, Math.round(D / 2000))
    const kf: MotionKeyframe[] = Array.from({ length: 2 * half + 1 }, (_, i) => ({
      o: r3(i / (2 * half)),
      glow: i % 2 ? glow : 0,
      bright: i % 2 ? 1.06 : 1,
    }))
    // two dips of 60 ms, 150 ms apart, clear of the period's ends (under 3 flashes a second:
    // a shorter period has none)
    const at = D * (0.2 + 0.5 * mulberry32(seed)())
    for (const t of duration < 1000 ? [] : [at, at + 210])
      kf.push(
        { o: r3(t / D), opacity: 1 },
        { o: r3((t + 10) / D), opacity: 0.55 },
        { o: r3((t + 60) / D), opacity: 0.55 },
        { o: r3((t + 80) / D), opacity: 1 },
      )
    return kf.sort((a, b) => a.o - b.o)
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
