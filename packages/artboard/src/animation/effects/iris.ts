// SPDX-License-Identifier: Apache-2.0
// Iris (docs/spec/motion.md, 2.4 and 9.9): a circle opens from a point of the picture (its
// centre by default) until it reaches the farthest corner.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const iris: MotionEffect = {
  id: 'iris',
  kind: 'entrance',
  duration: 1000,
  easing: 'reveal',
  params: { x: 50, y: 50 },
  keyframes: ({ box, params }) => {
    const cx = num(params.x, 50)
    const cy = num(params.y, 50)
    const w = Math.max(1, box.width)
    const h = Math.max(1, box.height)
    // circle() percentages refer to the box's diagonal / √2
    const ref = Math.hypot(w, h) / Math.SQRT2
    const far = Math.max(
      ...[
        [0, 0],
        [w, 0],
        [0, h],
        [w, h],
      ].map(([x, y]) => Math.hypot(x! - (cx / 100) * w, y! - (cy / 100) * h)),
    )
    const r = Math.ceil((far / ref) * 1000) / 10 + 1
    return [
      { o: 0, circle: [0, cx, cy] },
      { o: 1, circle: [r, cx, cy] },
    ]
  },
  reduced: 'fade',
  // PowerPoint's Circle preset is not written yet (9.4): a zoom
  pptx: lossy('zoom'),
  video: 'exact',
}
