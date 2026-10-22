// SPDX-License-Identifier: Apache-2.0
// Chalk write (docs/spec/motion.md, 2.3 and 9.9): written grapheme by grapheme (`speed` ms
// each), each wiped in along its width with a seeded wobble.
import { cssEasing } from '../easing'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import { num, rtl, wipeFrom } from './kit'

export const chalkWrite: MotionEffect = {
  id: 'chalk-write',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  params: { speed: 45 },
  runtime: (ctx) => {
    const text = ctx.text ?? ''
    const segs = animatedSegments(text, ctx.split === 'word' ? 'word' : 'grapheme')
    const n = segs.length
    const D = Math.max(1, ctx.duration)
    const speed = Math.max(10, num(ctx.params.speed, 45))
    // each grapheme takes two and a half beats; the beat shrinks to fit the run
    const st = n > 1 ? Math.min(speed, D / (n + 1.5)) : 0
    const d = n > 1 ? Math.min(D, st * 2.5) : D
    const rand = mulberry32(ctx.seed)
    const back = rtl(text)
    const r = (v: number) => Math.round(v * 1e5) / 1e5
    const e = cssEasing('ease-out')!
    const per: SegmentCell[] = segs.map((_, i) => {
      const a = r((i * st) / D)
      const b = r(Math.min(D, i * st + d) / D)
      const wobble = r((rand() - 0.5) * 4)
      const lift = r((rand() - 0.5) * 2)
      const hide: [number, number, number, number] = back ? [0, 0, 0, 100] : [0, 100, 0, 0]
      return {
        k: [
          { o: 0, inset: hide, rotate: wobble, y: lift },
          ...(a > 0 ? [{ o: a, inset: hide, rotate: wobble, y: lift }] : []),
          { o: b, inset: [0, 0, 0, 0], rotate: 0, y: 0 },
          ...(b < 1
            ? [{ o: 1, inset: [0, 0, 0, 0] as [number, number, number, number], rotate: 0, y: 0 }]
            : []),
        ],
        e,
      }
    })
    return { seg: { by: ctx.split === 'word' ? 'word' : 'grapheme', n, per } }
  },
  reduced: 'fade',
  pptx: wipeFrom(),
  video: 'exact',
}
