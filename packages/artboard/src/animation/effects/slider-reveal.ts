// SPDX-License-Identifier: Apache-2.0
// Slider reveal (docs/spec/motion.md, 9.13; vitrail's before/after, palimpsest's compare):
// on the "after" picture laid over the "before" one, it is uncovered from `from` (left or
// right) to `at` % and holds, then uncovers fully, so the page ends on the picture as
// designed; a handle (MotionParts: a divider with a round grip) rides the edge and fades at
// the end. On an exported website the viewer can then drag the divider (hooks.ts).
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { num, wipeFrom } from './kit'
import { r3 } from './kit-gallery'

/** the uncovered share at each moment: none, `at`, held, all */
const STOPS = [0, 0.35, 0.65, 1]

const shares = (at: number) => [0, at, at, 1]

export const sliderReveal: MotionEffect = {
  id: 'slider-reveal',
  kind: 'entrance',
  duration: 2400,
  easing: 'settle',
  params: { from: 'left', at: 50, color: '#ffffff' },
  drag: true,
  keyframes: ({ params }): MotionKeyframe[] => {
    const right = params.from === 'right'
    const at = Math.min(100, Math.max(0, num(params.at, 50))) / 100
    return shares(at).map((v, i) => ({
      o: STOPS[i]!,
      inset: right ? [0, 0, 0, r3(100 - 100 * v)] : [0, r3(100 - 100 * v), 0, 0],
    }))
  },
  parts: ({ params, box }) => {
    const right = params.from === 'right'
    const at = Math.min(100, Math.max(0, num(params.at, 50))) / 100
    const w = box.width
    const x = shares(at).map((v) => r3(right ? w * (1 - v) : w * v))
    // it comes with the picture and goes once the picture is whole
    return {
      handle: [
        { o: 0, x: x[0]!, opacity: 0 },
        { o: 0.03, opacity: 1 },
        { o: STOPS[1]!, x: x[1]! },
        { o: STOPS[2]!, x: x[2]! },
        { o: 0.9, opacity: 1 },
        { o: 1, x: x[3]!, opacity: 0 },
      ],
    }
  },
  reduced: 'fade',
  pptx: wipeFrom('left'),
  video: 'the handle part is drawn at the edge',
}
