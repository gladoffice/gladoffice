// SPDX-License-Identifier: Apache-2.0
// Mesh drift (docs/spec/motion.md, 2.9 and 9.12): a slow loop for gradient meshes, auroras
// and soft grounds. The element breathes in to `1 + amount` and back while its centre
// circles a seeded way round, never further than the zoom keeps covered, clipped to its own
// box, and its hue swings ±`hue`; it is at rest at the start of each period, so the loop
// and static exports agree. Its colours seem to drift (the gradient's own stops do not move).
import type { MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import { periodic } from './kit-b2'
import { num } from './kit'

const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0

export const meshDrift: MotionEffect = {
  id: 'mesh-drift',
  kind: 'loop',
  duration: 18000,
  easing: 'linear',
  params: { amount: 0.12, hue: 8 },
  keyframes: ({ params, seed }) => {
    const amount = Math.min(0.3, Math.max(0, num(params.amount, 0.12)))
    const hue = Math.min(30, Math.max(0, num(params.hue, 8)))
    const rand = mulberry32(seed)
    const start = 2 * Math.PI * rand()
    const turn = rand() < 0.5 ? 1 : -1
    return periodic(36, 0, (u) => {
      const s = 1 + (amount * (1 - Math.cos(2 * Math.PI * u))) / 2
      // the pan, in % of the box, within 90 % of what the zoom keeps covered
      const m = 45 * (s - 1)
      const a = start + turn * 2 * Math.PI * u
      const dx = m * Math.cos(a)
      const dy = m * Math.sin(a)
      return {
        scale: r3(s),
        xp: r3(dx),
        yp: r3(dy),
        hue: r3(hue * Math.sin(2 * Math.PI * u)),
        // the box in the element's own coordinates once scaled about its centre and moved
        inset: [
          r3(50 - (50 + dy) / s),
          r3(50 - (50 - dx) / s),
          r3(50 - (50 - dy) / s),
          r3(50 - (50 + dx) / s),
        ],
      }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
