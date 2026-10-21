// SPDX-License-Identifier: Apache-2.0
// Decode (docs/spec/motion.md, 2.3 and 9.9): every grapheme scrambles through seeded
// characters of the text's own script, changing every 50 ms, and they lock from the first
// to the last (`stagger` ms apart).
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import type { MotionKeyframe } from '../frame'
import { num, scramble, wipeFrom } from './kit'

/** ms between scrambled characters */
const TICK = 50

export const decode: MotionEffect = {
  id: 'decode',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  params: { stagger: 30 },
  runtime: (ctx) => {
    const text = ctx.text ?? ''
    const segs = animatedSegments(text, 'grapheme')
    const D = Math.max(1, ctx.duration)
    const n = segs.length
    const st = n > 1 ? Math.min(num(ctx.params.stagger, 30), (0.65 * D) / (n - 1)) : 0
    const first = D - st * (n - 1)
    const r = (v: number) => Math.round(v * 1e5) / 1e5
    const per: SegmentCell[] = segs.map((s, i) => {
      const lock = first + i * st
      const count = Math.max(1, Math.ceil(lock / TICK))
      const lines = [...scramble(s.s, text, count, ctx.seed + i + 1), s.s]
      const xk: MotionKeyframe[] = [{ o: 0, yp: 0 }]
      for (let j = 1; j < count; j++)
        xk.push({ o: r((j * TICK) / D), yp: -r((j / lines.length) * 100) })
      xk.push({ o: r(Math.min(1, lock / D)), yp: -r((count / lines.length) * 100) })
      if (lock < D) xk.push({ o: 1, yp: -r((count / lines.length) * 100) })
      return { x: lines.join('\n'), xk, xe: 'steps(1,end)' }
    })
    return { seg: { by: 'grapheme', n, per } }
  },
  reduced: 'fade',
  pptx: wipeFrom(),
  video: 'exact; the text keeps its final width',
}
