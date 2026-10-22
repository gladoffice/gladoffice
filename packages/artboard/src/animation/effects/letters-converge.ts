// SPDX-License-Identifier: Apache-2.0
// Letters converge (docs/spec/motion.md, 9.13; luthier's title): the letters start spread
// out from the text's centre, each `spread` em further per letter from it (as a share of
// its own width, about 0.6 em), and close up while fading in, 45 ms apart in reading order,
// on luthier's long expo-out. The word keeps its centre.
import { cssEasing } from '../easing'
import type { SegmentCell } from '../pieces'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import { lossy, num } from './kit'
import { inTurn, r3 } from './kit-gallery'

export const lettersConverge: MotionEffect = {
  id: 'letters-converge',
  kind: 'entrance',
  duration: 1800,
  easing: 'cubic-bezier(.19,1,.22,1)',
  params: { spread: 0.16, stagger: 45 },
  // anything but text fades in
  keyframes: ({ type, text }) => (type === 'text' && text ? [] : [{ o: 0, opacity: 0 }]),
  runtime: (ctx) => {
    if (ctx.type !== 'text' || !ctx.text) return {}
    const segs = animatedSegments(ctx.text, 'grapheme')
    const n = segs.length
    const D = Math.max(1, ctx.duration)
    const { run, st } = inTurn(n, D, num(ctx.params.stagger, 45), 0.5)
    const spread = (num(ctx.params.spread, 0.16) / 0.6) * 100
    const c = (n - 1) / 2
    // the element's own easing where CSS has it (not a spring or stepped time)
    const e = (ctx.easing && cssEasing(ctx.easing)) || 'cubic-bezier(.19,1,.22,1)'
    const per: SegmentCell[] = segs.map((_, i) => {
      const a = r3((i * st) / D)
      const from = { opacity: 0, xp: r3((i - c) * spread) }
      return {
        k: [
          { o: 0, ...from },
          ...(a > 0 ? [{ o: a, ...from }] : []),
          { o: r3(Math.min(1, a + run / D)), opacity: 1, xp: 0 },
        ],
        e,
      }
    })
    return { seg: { by: 'grapheme', n, per } }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
