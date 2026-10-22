// SPDX-License-Identifier: Apache-2.0
// Caption slam (docs/spec/motion.md, 2.3 H): an Impact-style caption drops from 140 % to
// its size on twos, then the page shakes for four frames, each smaller, in seeded
// directions.
import type { MotionEffect } from '../registry'
import { r2, rng } from './humour'
import { num } from './kit'

export const captionSlam: MotionEffect = {
  id: 'caption-slam',
  kind: 'entrance',
  duration: 500,
  easing: 'linear',
  fps: 12,
  params: { from: 1.4, shake: 10 },
  sample: (p, { duration, params, seed }) => {
    const frame = Math.floor((p * duration * 12) / 1000 + 1e-6)
    const k = frame - 1
    let shake: [number, number] = [0, 0]
    if (p < 1 && k >= 0 && k < 4) {
      const a = num(params.shake, 10) * (1 - k / 4)
      const turn = Math.PI * k + (rng(seed, k)() - 0.5) * 1.2
      shake = [r2(Math.cos(turn) * a), r2(Math.sin(turn) * a * 0.6)]
    }
    return { opacity: 1, scale: p < 1 && frame === 0 ? num(params.from, 1.4) : 1, shake }
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'the page is drawn offset by the frame shake',
}
