// SPDX-License-Identifier: Apache-2.0
// The exits that move and fade (docs/spec/editors.md, Emphasis and exit animations): the
// element as one, or a text's lines, words or letters in turn (docs/spec/motion.md, 9.39).
import type { MotionFrame } from '../frame'
import type { EffectContext, MotionEffect, PptxMapping } from '../registry'
import { easedSegments, num, segmentCount } from './kit'

const SPLITS = new Set(['line', 'word', 'grapheme'])

/** what a text leaves by; a step's own `split` was never read here, so old files stay whole */
const splitOf = ({ text, warped, params }: EffectContext) =>
  text && !warped && SPLITS.has(String(params.split)) ? String(params.split) : null

export const exitTo = (id: string, to: MotionFrame, pptx: PptxMapping): MotionEffect => ({
  id,
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  params: { split: 'none', stagger: 40 },
  keyframes: (ctx) => (splitOf(ctx) ? [] : [{ o: 1, ...to }]),
  runtime: (ctx) => {
    const by = splitOf(ctx)
    if (!by) return {}
    const n = segmentCount(ctx, by)
    return {
      seg: {
        by,
        ...(n !== undefined ? { n } : {}),
        ...easedSegments(ctx, [{ o: 1, ...to }], 'classic', {
          n,
          st: Math.min(500, Math.max(0, num(ctx.params.stagger, 40))),
          m: 0.5,
        }),
      },
    }
  },
  reduced: 'fade',
  pptx,
  video: 'exact',
})
