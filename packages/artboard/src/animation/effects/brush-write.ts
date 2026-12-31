// SPDX-License-Identifier: Apache-2.0
// Brush write (docs/spec/motion.md, 9.38): the text is written word after word with a dry
// brush, each word uncovered along its reading direction by an edge of ragged bristles.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { animatedSegments } from '../segment'
import type { SegmentCell } from '../pieces'
import { rtl, wipeFrom } from './kit'

const BRISTLES = 9
const r = (v: number) => Math.round(v * 1e4) / 1e4

/** the word shown up to the brush, `q` of the way along, as a polygon in % of its box */
function stroke(q: number, back: boolean, rand: () => number): number[] {
  // the bristles part as the brush sets down and close again as it lifts
  const dry = 22 * Math.min(1, 8 * q, 8 * (1 - q))
  const front = -12 + 124 * q
  const x = (v: number) => r(back ? 100 - v : v)
  const out = [x(-12), -30]
  for (let i = 0; i < BRISTLES; i++) {
    const to = x(front - dry * rand())
    // past the box, so ascenders and accents outside the line are not cut
    out.push(to, r(-30 + (160 * i) / BRISTLES), to, r(-30 + (160 * (i + 1)) / BRISTLES))
  }
  return [...out, x(-12), 130]
}

export const brushWrite: MotionEffect = {
  id: 'brush-write',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  runtime: (ctx) => {
    const text = ctx.text ?? ''
    const by = ctx.split === 'grapheme' ? 'grapheme' : 'word'
    const segs = animatedSegments(text, by)
    const rand = mulberry32(ctx.seed)
    // a word takes its share of the run by its length, and a moment to set the brush down
    const weights = segs.map((s) => Array.from(s.s).length + 1)
    const total = weights.reduce((a, b) => a + b, 0) || 1
    let sum = 0
    const per: SegmentCell[] = weights.map((w, i) => {
      const back = rtl(segs[i]!.s)
      const a = sum / total
      sum += w
      const b = Math.min(1, sum / total)
      const at = (q: number) => ({ o: r(a + (b - a) * q), polygon: stroke(q, back, rand) })
      return {
        k: [
          ...(a > 0 ? [{ ...at(0), o: 0 }] : []),
          ...[0, 0.15, 0.4, 0.65, 0.85, 1].map(at),
          ...(b < 1 ? [{ ...at(1), o: 1 }] : []),
        ],
        e: 'linear',
      }
    })
    return { seg: { by, n: segs.length, per } }
  },
  reduced: 'fade',
  pptx: wipeFrom(),
  video: 'exact',
}
