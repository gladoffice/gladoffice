// SPDX-License-Identifier: Apache-2.0
// Smear in (docs/spec/motion.md, 2.7 and 9.17): an anime smear frame. The element flies in
// from `from` over 45 % of the run, stretched along its travel and blurred, overshoots by
// a few px squashed and settles.
import type { MotionEffect } from '../registry'
import { sideOf } from './kit'

export const smearIn: MotionEffect = {
  id: 'smear-in',
  kind: 'entrance',
  duration: 360,
  easing: 'linear',
  params: { from: 'left' },
  keyframes: ({ params, box, page }) => {
    const side = sideOf(params.from)
    const across = side === 'left' || side === 'right'
    const sign = side === 'left' || side === 'top' ? -1 : 1
    const d = Math.round(
      0.35 * (across ? page.width : page.height) + (across ? box.width : box.height) * 0.5,
    )
    const over = Math.round(0.03 * d)
    const move = (n: number) => (across ? { x: sign * n } : { y: sign * n })
    const stretch = (k: number) => (across ? { sx: k, sy: 1 } : { sx: 1, sy: k })
    return [
      { o: 0, opacity: 0, ...move(d), ...stretch(1.6), blur: 6 },
      { o: 0.12, opacity: 1 },
      { o: 0.45, ...move(-over), ...stretch(0.92), blur: 0 },
      { o: 0.62, ...move(Math.round(over / 3)), ...stretch(1.02) },
      { o: 1, ...move(0), ...stretch(1) },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction: 'left', lossy: true },
  video: 'exact',
}
