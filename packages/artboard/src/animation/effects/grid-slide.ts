// SPDX-License-Identifier: Apache-2.0
// Grid slide (docs/spec/motion.md, 2.2 and 9.7): slides exactly `units` grid units (1/12 of
// the page) along `axis`, clipped to its own box, and stops hard; no fade.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const gridSlide: MotionEffect = {
  id: 'grid-slide',
  kind: 'entrance',
  duration: 700,
  easing: 'reveal',
  params: { axis: 'x', units: 1 },
  keyframes: ({ params, page, box }) => {
    const y = params.axis === 'y'
    const unit = ((y ? page.height : page.width) / 12) * num(params.units, 1)
    const share = Math.min(100, (unit / Math.max(1, y ? box.height : box.width)) * 100)
    const r = (n: number) => Math.round(n * 1000) / 1000
    return y
      ? [
          { o: 0, y: -r(unit), inset: [r(share), 0, 0, 0] },
          { o: 1, y: 0, inset: [0, 0, 0, 0] },
        ]
      : [
          { o: 0, x: -r(unit), inset: [0, 0, 0, r(share)] },
          { o: 1, x: 0, inset: [0, 0, 0, 0] },
        ]
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'left'),
  video: 'exact',
}
