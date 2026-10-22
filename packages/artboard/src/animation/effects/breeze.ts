// SPDX-License-Identifier: Apache-2.0
// Breeze (docs/spec/motion.md, 2.9): a loop; the element sways from its attachment point
// (`pivot` top: a hanging flag or tassel; bottom: a plant), on a phase from its seed.
import type { MotionEffect } from '../registry'
import { mulberry32 } from '../random'
import { periodic, round } from './kit-b2'

export const breeze: MotionEffect = {
  id: 'breeze',
  kind: 'loop',
  duration: 4000,
  easing: 'linear',
  params: { angle: 2.5, pivot: 'top' },
  keyframes: ({ box, params, seed }) => {
    const angle = Number(params.angle) || 0
    // the pivot from the centre, turned with the element: (0, ∓h/2)
    const arm = params.pivot === 'bottom' ? box.height / 2 : -box.height / 2
    const own = (box.rotation * Math.PI) / 180
    return periodic(24, mulberry32(seed)(), (u) => {
      const deg = angle * Math.sin(2 * Math.PI * u)
      const t = (deg * Math.PI) / 180
      // the centre turned about the pivot: P + R(t)(C − P), with C − P = (0, −arm)
      const dx = arm * Math.sin(t)
      const dy = arm - arm * Math.cos(t)
      return {
        rotate: round(deg, 1e3),
        x: round(dx * Math.cos(own) - dy * Math.sin(own), 1e3),
        y: round(dx * Math.sin(own) + dy * Math.cos(own), 1e3),
      }
    })
  },
  reduced: 'none',
  pptx: { effect: 'teeter', lossy: true },
  video: 'exact',
}
