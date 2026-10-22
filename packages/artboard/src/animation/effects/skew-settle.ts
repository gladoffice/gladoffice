// SPDX-License-Identifier: Apache-2.0
// Skew settle (docs/spec/motion.md, 9.13; velodrome's poster type): the element lands
// banked and snaps level. From the bottom it rises `distance` sheared along y by `skew`°
// (velodrome's sections: skewY 2.4°, 3 rem); from a side it is flung in sheared against
// its travel (the masthead: skewX −18°, 9 % of the page). Both on velodrome's slam curve,
// which kicks past level before resting; the fade is done by 53 % of the run.
import type { MotionEffect } from '../registry'
import { lossy, num, sideOf } from './kit'
import { r3 } from './kit-gallery'
import { pageUnit } from './units'

export const skewSettle: MotionEffect = {
  id: 'skew-settle',
  kind: 'entrance',
  duration: 950,
  easing: 'cubic-bezier(.2,1.4,.3,1)',
  params: { from: 'bottom' },
  keyframes: ({ params, page }) => {
    const from = sideOf(params.from, 'bottom')
    const side = from === 'left' || from === 'right'
    const skew = num(params.skew, side ? 18 : 2.4)
    const distance = num(params.distance, side ? 0.09 * page.width : 48 * pageUnit(page))
    const sign = from === 'left' || from === 'top' ? -1 : 1
    const start = side
      ? { x: r3(sign * distance), skew: [r3(sign * skew), 0] as [number, number] }
      : { y: r3(sign * distance), skew: [0, r3(sign * skew)] as [number, number] }
    return [
      { o: 0, opacity: 0, ...start },
      { o: 0.53, opacity: 1 },
      { o: 1, x: 0, y: 0, skew: [0, 0] },
    ]
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact',
}
