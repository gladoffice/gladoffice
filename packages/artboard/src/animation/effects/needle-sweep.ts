// SPDX-License-Identifier: Apache-2.0
// Needle sweep (docs/spec/motion.md, 9.11; shortwave's S-meter, nordlys's gauge): a gauge
// needle, drawn at its value, swings from `from` degrees to it about `pivot` on a closed-form
// spring (shortwave's meter overshoots by about a third, then settles), fitted to the run.
// As a loop it quivers ±`quiver`° about its value (nordlys).
import { springAt } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { pivotOf, pivotTurn } from './kit-gallery'

export const needleSweep: MotionEffect = {
  id: 'needle-sweep',
  kind: 'entrance',
  duration: 1600,
  easing: 'linear',
  params: { from: -120, pivot: 'bottom', damping: 0.35, quiver: 0.6 },
  sample: (p, { box, params, duration, loop, seed }) => {
    const pivot = pivotOf(params.pivot, 'bottom')
    // nordlys: a slow breath of ±0.55° about the value
    if (loop)
      return pivotTurn(
        box,
        pivot,
        num(params.quiver, 0.6) * Math.sin(2 * Math.PI * (p + mulberry32(seed)())),
      )
    const z = Math.min(0.95, Math.max(0.1, num(params.damping, 0.35)))
    // the spring settles (0.1 %) at the end of the run
    const omega = 6.9 / (z * Math.max(0.05, duration / 1000))
    const k = p >= 1 ? 1 : springAt({ damping: z, omega }, (p * duration) / 1000)
    return pivotTurn(box, pivot, num(params.from, -120) * (1 - k))
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
