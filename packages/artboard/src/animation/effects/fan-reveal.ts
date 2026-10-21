// SPDX-License-Identifier: Apache-2.0
// Fan reveal (docs/spec/motion.md, 2.7 and 9.9): a fan opens from the bottom centre in
// mirrored pairs of rays, centre first, `pairs` of them `stagger` ms apart.
import { easing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** points on the fan's arc */
const ARC = 12

export const fanReveal: MotionEffect = {
  id: 'fan-reveal',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  params: { pairs: 6, stagger: 70 },
  sample: (p, { box, params, duration }) => {
    const n = Math.max(1, Math.min(12, Math.round(num(params.pairs, 6))))
    const D = Math.max(1, duration)
    const st = Math.min(num(params.stagger, 70), (D * 0.6) / Math.max(1, n - 1))
    const d = D - st * (n - 1)
    const ease = easing('settle')
    const t = p * D
    // the half angle: each pair opens its share of 95°
    let half = 0
    for (let k = 0; k < n; k++) half += ease(Math.min(1, Math.max(0, (t - k * st) / d))) * (95 / n)
    const w = Math.max(1, box.width)
    const h = Math.max(1, box.height)
    const R = Math.hypot(w / 2, h) * 1.2
    const r = (v: number) => Math.round(v * 1000) / 1000
    const poly = [50, 100]
    for (let j = 0; j <= ARC; j++) {
      const a = ((-half + (2 * half * j) / ARC) * Math.PI) / 180
      poly.push(r(50 + ((R * Math.sin(a)) / w) * 100), r(100 - ((R * Math.cos(a)) / h) * 100))
    }
    return { polygon: poly }
  },
  reduced: 'fade',
  pptx: lossy('zoom'),
  video: 'exact',
}
