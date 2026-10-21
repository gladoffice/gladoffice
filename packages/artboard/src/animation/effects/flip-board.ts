// SPDX-License-Identifier: Apache-2.0
// Flip board (docs/spec/motion.md, 2.3 and 9.9): split-flap cells flip through 4 to 7
// seeded characters (`flips` sets the number) to the final one, 70 ms a flip, each flip a
// quick squash of the cell.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import type { MotionKeyframe } from '../frame'
import { num, scramble, wipeFrom } from './kit'

export const flipBoard: MotionEffect = {
  id: 'flip-board',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  params: { flip: 70 },
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.08, opacity: 1 },
  ],
  runtime: (ctx) => {
    const text = ctx.text ?? ''
    const segs = animatedSegments(text, 'grapheme')
    const D = Math.max(1, ctx.duration)
    const rand = mulberry32(ctx.seed)
    const flips = segs.map(() =>
      ctx.params.flips !== undefined
        ? Math.max(1, Math.min(12, Math.round(num(ctx.params.flips, 5))))
        : 4 + Math.floor(rand() * 4),
    )
    const most = Math.max(1, ...flips)
    const flip = Math.min(num(ctx.params.flip, 70), D / (most + 1))
    const st = segs.length > 1 ? Math.min(20, (D - most * flip) / (segs.length - 1)) : 0
    const r = (n: number) => Math.round(n * 1e5) / 1e5
    const per: SegmentCell[] = segs.map((s, i) => {
      const f = flips[i]!
      const start = Math.max(0, Math.min(i * st, D - f * flip))
      const lines = [...scramble(s.s, text, f, ctx.seed + i + 1), s.s]
      const xk: MotionKeyframe[] = [{ o: 0, yp: 0 }]
      const k: MotionKeyframe[] = [{ o: 0, sy: 1 }]
      for (let j = 1; j <= f; j++) {
        const t = start + j * flip
        xk.push({ o: r(t / D), yp: -r((j / lines.length) * 100) })
        k.push(
          { o: r((t - flip / 2) / D), sy: 1 },
          { o: r(t / D), sy: 0.15 },
          { o: r(Math.min(D, t + flip / 2) / D), sy: 1 },
        )
      }
      xk.push({ o: 1, yp: -r((f / lines.length) * 100) })
      k.push({ o: 1, sy: 1 })
      return { x: lines.join('\n'), xk, xe: 'steps(1,end)', k, e: 'linear' }
    })
    return { seg: { by: 'grapheme', n: segs.length, per } }
  },
  reduced: 'fade',
  pptx: wipeFrom(),
  video: 'exact',
}
