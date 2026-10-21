// SPDX-License-Identifier: Apache-2.0
// Progress fill (docs/spec/motion.md, 2.5): a bar fills along its length, from the left
// (from the bottom when it is tall); a ring or gauge fills clockwise from 12 o'clock.
import type { MotionEffect } from '../registry'
import { sweepFrames } from './kit-b2'

export const progressFill: MotionEffect = {
  id: 'progress-fill',
  kind: 'entrance',
  duration: 1200,
  easing: 'reveal',
  curve: true,
  params: { shape: 'auto' },
  keyframes: ({ box, params }) => {
    const { width: w, height: h } = box
    const ring =
      params.shape === 'ring' || (params.shape !== 'bar' && h > 0 && Math.abs(w / h - 1) < 0.2)
    if (ring) return sweepFrames()
    return [
      { o: 0, inset: w >= h ? [0, 100, 0, 0] : [100, 0, 0, 0] },
      { o: 1, inset: [0, 0, 0, 0] },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left' },
  video: 'exact',
}
