// SPDX-License-Identifier: Apache-2.0
// Odometer (docs/spec/motion.md, 2.3 and 9.9): each digit column rolls up to its value on
// a strip of digits; the units column turns `turns` times, each column to its left once
// less.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import { lossy, num } from './kit'

export const odometer: MotionEffect = {
  id: 'odometer',
  kind: 'entrance',
  duration: 1400,
  easing: 'settle',
  params: { turns: 2 },
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.12, opacity: 1 },
  ],
  runtime: (ctx) => {
    const segs = animatedSegments(ctx.text ?? '', 'grapheme')
    const turns = Math.max(0, Math.min(5, Math.round(num(ctx.params.turns, 2))))
    const e = cssEasing(ctx.easing ?? 'settle') ?? 'linear'
    // a digit's column: its place from the right within its number (separators skipped)
    const place: number[] = []
    let k = 0
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i]!.s
      if (/^[0-9]$/.test(s)) place[i] = k++
      else if (!/^[.,\u00a0\u202f' ]$/.test(s)) k = 0
    }
    const per: SegmentCell[] = segs.map((s, i) => {
      if (place[i] === undefined) return {}
      const d = Number(s.s)
      const spins = Math.max(0, turns - place[i]!)
      const lines = Array.from({ length: spins * 10 + d + 1 }, (_, j) => String(j % 10))
      return {
        x: lines.join('\n'),
        xk: [
          { o: 0, yp: 0 },
          { o: 1, yp: -Math.round(((lines.length - 1) / lines.length) * 1e5) / 1e3 },
        ],
        xe: e,
      }
    })
    return { seg: { by: 'grapheme', n: segs.length, per } }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
