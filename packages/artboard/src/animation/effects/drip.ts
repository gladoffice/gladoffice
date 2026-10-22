// SPDX-License-Identifier: Apache-2.0
// Drip (docs/spec/motion.md, 2.6 and 9.12): glaze or paint pouring. A clip polygon whose
// top edge flows down the element, wavering, with `drips` seeded fingers running up to
// `length` (% of the height) ahead of it; the whole element shows at the end.
import { mulberry32, valueNoise } from '../random'
import type { MotionEffect } from '../registry'
import { baked, round } from './kit-b2'
import { num, wipeFrom } from './kit'

/** samples across the element */
const STEPS = 80

export const drip: MotionEffect = {
  id: 'drip',
  kind: 'entrance',
  duration: 1400,
  // baked into the keyframes (glide), played linearly
  easing: 'linear',
  params: { drips: 8, length: 18 },
  keyframes: ({ params, seed }) => {
    const rand = mulberry32(seed)
    const count = Math.max(0, Math.min(24, Math.round(num(params.drips, 8))))
    const most = Math.max(2, Math.min(40, num(params.length, 18)))
    const drips = Array.from({ length: count }, () => ({
      x: 4 + 92 * rand(),
      w: 1.2 + 1.8 * rand(),
      l: most * (0.4 + 0.6 * rand()),
    }))
    /** how far below the front each x is: the drips' rounded fingers */
    const ahead = (x: number) => {
      let d = 0
      for (const p of drips) {
        const u = Math.abs(x - p.x) / p.w
        if (u < 1) d = Math.max(d, p.l * Math.sqrt(1 - u ** 4))
      }
      return d
    }
    return baked(14, 'glide', (q) => {
      // the front passes the bottom by the longest drip, so the whole element shows
      const front = q * (102 + most)
      const wave = 1.5 * Math.min(1, 4 * q)
      const run = Math.min(1, 2.5 * q)
      const edge: number[] = []
      for (let j = STEPS; j >= 0; j--) {
        const x = (100 * j) / STEPS
        const y =
          front - wave * valueNoise(seed, x / 6) - most * Math.min(1, q * 1.5) + run * ahead(x)
        edge.push(round(x), round(Math.max(-1, y)))
      }
      return { polygon: [-1, -1, 101, -1, 101, edge[1]!, ...edge, -1, edge.at(-1)!] }
    })
  },
  reduced: 'fade',
  pptx: wipeFrom('top'),
  video: 'exact',
}
