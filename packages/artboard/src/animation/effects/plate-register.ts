// SPDX-License-Identifier: Apache-2.0
// Plate register (docs/spec/motion.md, 2.7 and 9.9): the element's colour plates arrive
// misregistered (12–24 px in a seeded direction; with `distance`, that % of the element's
// shorter side, give or take a third: 9.24), slide into register with a last 1 px drift,
// and the element prints under them.
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const plateRegister: MotionEffect = {
  id: 'plate-register',
  kind: 'entrance',
  duration: 1100,
  easing: 'settle',
  // 0: the standard 12–24 px
  params: { distance: 0 },
  keyframes: ({ seed, box, params }) => {
    const rand = mulberry32(seed)
    const angle = rand() * Math.PI * 2
    const d =
      Number(params.distance) > 0
        ? (Number(params.distance) / 100) * Math.min(box.width, box.height)
        : 18
    const dist = d * (2 / 3 + (rand() * 2) / 3)
    const dx = Math.round(Math.cos(angle) * dist)
    const dy = Math.round(Math.sin(angle) * dist)
    return [
      { o: 0, opacity: 0, plates: [dx, dy] },
      { o: 0.55, opacity: 1 },
      { o: 0.8, plates: [Math.sign(dx), Math.sign(dy)] },
      { o: 1, plates: [0, 0] },
    ]
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
