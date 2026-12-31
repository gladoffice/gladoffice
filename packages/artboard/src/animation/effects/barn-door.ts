// SPDX-License-Identifier: Apache-2.0
// Barn door, PowerPoint's Split (docs/spec/motion/effects.md, 2.4): two doors open from the
// middle line (`axis`: the line's direction), or with `inward` close in from the edges.
import type { MotionEffect } from '../registry'

/** what shows at an opening `k` (0–1), x and y pairs in % of a vertical line's split */
export function doors(k: number, inward: boolean): number[] {
  const a = Math.round(k * 5000) / 100
  // inward: a strip at each edge (one polygon whose bottom edges meet at zero width)
  return inward
    ? [0, 0, a, 0, a, 100, 100 - a, 100, 100 - a, 0, 100, 0, 100, 100, 0, 100]
    : [50 - a, 0, 50 + a, 0, 50 + a, 100, 50 - a, 100]
}

const turn = (flat: number[]) => flat.map((_, i) => flat[i % 2 === 0 ? i + 1 : i - 1]!)

export const barnDoor: MotionEffect = {
  id: 'barn-door',
  kind: 'entrance',
  duration: 500,
  easing: 'linear',
  params: { axis: 'vertical', inward: false },
  keyframes: ({ params }) => {
    const inward = params.inward === true
    const at = (k: number) =>
      params.axis === 'horizontal' ? turn(doors(k, inward)) : doors(k, inward)
    return [
      { o: 0, polygon: at(0) },
      { o: 1, polygon: at(1) },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'splitIn' },
  video: 'exact',
}
