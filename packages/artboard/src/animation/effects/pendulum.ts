// SPDX-License-Identifier: Apache-2.0
// Pendulum (docs/spec/motion.md, 9.11; kinetik's mobiles): a damped swing about `pivot`,
// `angle · e^(−t/τ) · cos(2πt/period)` from a seeded side, τ fitted so it is at rest at the
// end of the run (closed form, not kinetik's integrator). As a loop, a steady swing of
// ±`swing`° once a run from a seeded phase. Children with pendulums of their own swing
// inside a swinging group.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { pivotOf, pivotTurn } from './kit-gallery'

export const pendulum: MotionEffect = {
  id: 'pendulum',
  kind: 'entrance',
  duration: 4000,
  easing: 'linear',
  params: { angle: 18, period: 1400, pivot: 'top', swing: 6 },
  sample: (p, { box, params, duration, seed, loop }) => {
    const pivot = pivotOf(params.pivot, 'top')
    const rand = mulberry32(seed)
    if (loop) {
      const phase = rand()
      return pivotTurn(box, pivot, num(params.swing, 6) * Math.sin(2 * Math.PI * (p + phase)))
    }
    if (p >= 1) return pivotTurn(box, pivot, 0)
    const side = rand() < 0.5 ? -1 : 1
    const t = (p * duration) / 1000
    // at the end the swing is down to 0.1 %
    const tau = Math.max(0.05, duration / 1000) / 6.9
    const T = Math.max(0.2, num(params.period, 1400) / 1000)
    const deg = side * num(params.angle, 18) * Math.exp(-t / tau) * Math.cos((2 * Math.PI * t) / T)
    return pivotTurn(box, pivot, deg)
  },
  reduced: 'fade',
  pptx: lossy('teeter'),
  video: 'exact',
}
