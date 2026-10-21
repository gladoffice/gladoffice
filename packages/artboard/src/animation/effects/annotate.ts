// SPDX-License-Identifier: Apache-2.0
// Annotate (docs/spec/motion.md, 2.5 H and 9.8): the red circle, arrow, underline or
// cross of a screenshot meme is drawn in one quick stroke on twos. A circle is uncovered
// by a sweep around its centre from a seeded start, a little past it, with a boil; the
// others are wiped from `from`.
import type { MotionEffect } from '../registry'
import { out3, r2, rng } from './humour'
import { HIDDEN_FROM } from './wipe'

const POINTS = 24

/** a sector of `turn` degrees from `start`, as a polygon over the box (in %) */
function sweep(start: number, turn: number): number[] {
  const out = [50, 50]
  for (let i = 0; i <= POINTS; i++) {
    const a = ((start + (turn * i) / POINTS) * Math.PI) / 180
    out.push(r2(50 + 100 * Math.cos(a)), r2(50 + 100 * Math.sin(a)))
  }
  return out
}

export const annotate: MotionEffect = {
  id: 'annotate',
  kind: 'entrance',
  duration: 450,
  easing: 'linear',
  fps: 12,
  params: { shape: 'circle', from: 'left' },
  sample: (p, { params, seed }) => {
    const q = out3(p)
    const boil = p < 1 ? (Math.floor(p * 6) % 2 ? 0.6 : -0.6) : 0
    if (params.shape !== 'circle') {
      const hidden = HIDDEN_FROM[String(params.from)] ?? HIDDEN_FROM.left!
      const inset = hidden.map((n) => r2(n * (1 - q))) as [number, number, number, number]
      return { opacity: 1, rotate: boil, inset }
    }
    // from the upper left, where a hand starts a circle; 380°: a little past the start
    const start = 200 + rng(seed)() * 50
    return { opacity: 1, rotate: boil, polygon: sweep(start, 380 * q) }
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
