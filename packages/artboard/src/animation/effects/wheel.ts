// SPDX-License-Identifier: Apache-2.0
// Wheel, PowerPoint's Wheel entrance (docs/spec/motion/effects.md, 2.4): `spokes` wedges
// sweep clockwise round the centre from twelve o'clock until they meet.
import type { MotionFrame } from '../frame'
import type { MotionEffect } from '../registry'
import { num } from './kit'

/** points on each wedge's arc; the same count at every progress, as clip polygons need */
const ARC = 12
/** past the corners of the box (the corners are 50·√2 ≈ 70.7 % from the centre) */
const R = 72

/** the wedges at progress `p` (0–1), x and y pairs in % of the box */
export function wheelPolygon(spokes: number, p: number): number[] {
  const n = Math.max(1, Math.min(8, Math.round(spokes)))
  const sweep = ((2 * Math.PI) / n) * Math.min(1, Math.max(0, p))
  const r = (v: number) => Math.round(v * 100) / 100
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const start = -Math.PI / 2 + (2 * Math.PI * i) / n
    out.push(50, 50)
    for (let j = 0; j <= ARC; j++) {
      const a = start + (sweep * j) / ARC
      out.push(r(50 + R * Math.cos(a)), r(50 + R * Math.sin(a)))
    }
  }
  return out
}

export const wheel: MotionEffect = {
  id: 'wheel',
  kind: 'entrance',
  duration: 500,
  easing: 'linear',
  params: { spokes: 1 },
  sample: (p, ctx): MotionFrame => ({ polygon: wheelPolygon(num(ctx.params.spokes, 1), p) }),
  reduced: 'fade',
  pptx: { effect: 'splitIn' },
  video: 'exact',
}
