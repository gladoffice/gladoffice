// SPDX-License-Identifier: Apache-2.0
// Neon on (docs/spec/motion.md, 2.3 and 9.9): the tube strikes, flickers two or three times
// (seeded; never more than three flashes a second) and blooms with a glow in its own colour
// that settles back to the element as it is.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const neonOn: MotionEffect = {
  id: 'neon-on',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  sample: (p, { seed, duration }) => {
    const rand = mulberry32(seed)
    const D = Math.max(1, duration)
    // the strike, then two or three dips of 60 ms, at least 340 ms apart (≤ 3 a second)
    const strike = 0.08
    const count = 2 + Math.floor(rand() * 2)
    const gap = Math.max(340, D / 4) / D
    const dips = Array.from({ length: count }, (_, i) => strike + 0.06 + i * gap + rand() * 0.04)
    const t = p
    const dip = dips.some((d) => t >= d && t < d + 60 / D && d + 60 / D < 0.98)
    const opacity = t < strike ? 0 : dip ? 0.2 : 1
    // the glow blooms to 12 px by 60 % of the run and settles to none
    const glow =
      t < strike
        ? 0
        : t < 0.6
          ? 12 * ((t - strike) / (0.6 - strike))
          : 12 * (1 - (t - 0.6) / 0.4) ** 2
    return { opacity, glow: Math.round(glow * 100) / 100 }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
