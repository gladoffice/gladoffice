// SPDX-License-Identifier: Apache-2.0
// Ken Burns (docs/spec/motion.md, 2.4 and 9.7): a slow push in with a small pan towards a
// focus point and back out, in one period, scaled and clipped inside the picture's own box
// so its edges never show. Played as a loop, it repeats.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { num } from './kit'

export const kenBurns: MotionEffect = {
  id: 'ken-burns',
  kind: 'loop',
  duration: 14000,
  easing: 'glide',
  // `x`, `y`: the focus point in % of the box (absent: a seeded corner)
  params: { scale: 1.08, pan: 3 },
  keyframes: ({ params, seed }) => {
    const s = Math.min(1.3, Math.max(1, num(params.scale, 1.08)))
    const rand = mulberry32(seed)
    const fx = num(params.x, rand() < 0.5 ? 30 : 70)
    const fy = num(params.y, rand() < 0.5 ? 35 : 65)
    // the pan, in % of the box, at most what the scale keeps covered
    const most = ((s - 1) / 2) * 95
    const pan = Math.min(num(params.pan, 3), most)
    const len = Math.hypot(fx - 50, fy - 50) || 1
    // towards the focus: the picture moves the other way
    const dx = (-(fx - 50) / len) * pan
    const dy = (-(fy - 50) / len) * pan
    const r = (n: number) => Math.round(n * 1000) / 1000
    // the box in the element's own coordinates once scaled about its centre and moved
    const inset: [number, number, number, number] = [
      r(50 - (50 + dy) / s),
      r(50 - (50 - dx) / s),
      r(50 - (50 - dy) / s),
      r(50 - (50 + dx) / s),
    ]
    return [
      { o: 0, scale: 1, xp: 0, yp: 0, inset: [0, 0, 0, 0] },
      { o: 0.5, scale: s, xp: r(dx), yp: r(dy), inset },
      { o: 1, scale: 1, xp: 0, yp: 0, inset: [0, 0, 0, 0] },
    ]
  },
  reduced: 'none',
  // PowerPoint's Grow/Shrink at 108 % is not written yet (9.4): the picture stays still
  pptx: null,
  video: 'exact; the main ambient motion of video',
}
