// SPDX-License-Identifier: Apache-2.0
// Progress fill (docs/spec/motion.md, 2.5): a bar fills along its length from `from` (auto:
// the left, the bottom when it is taller than wide); a ring or gauge fills clockwise from 12
// o'clock. What it is comes from `shape`, else from the element: a round shape is a ring, any
// other shape a bar, and something else (a picture, a group) a ring when it is about square.
import type { MotionEffect } from '../registry'
import { sweepFrames } from './kit-b2'

/** the round shapes of the library and PowerPoint's presets */
const ROUND = /^(circle|ring|pie|ellipse|oval|donut|arc|blockArc|chord)$/i

/** the inset that hides a bar filling from each side */
const HIDDEN: Record<string, [number, number, number, number]> = {
  left: [0, 100, 0, 0],
  right: [0, 0, 0, 100],
  top: [0, 0, 100, 0],
  bottom: [100, 0, 0, 0],
}

export const progressFill: MotionEffect = {
  id: 'progress-fill',
  kind: 'entrance',
  duration: 1200,
  easing: 'reveal',
  curve: true,
  params: { shape: 'auto', from: 'auto' },
  keyframes: ({ box, params, type, shape }) => {
    const { width: w, height: h } = box
    const ring =
      params.shape === 'ring' ||
      (params.shape !== 'bar' &&
        (type === 'shape' ? ROUND.test(shape ?? '') : h > 0 && Math.abs(w / h - 1) < 0.2))
    if (ring) return sweepFrames()
    const from = HIDDEN[String(params.from)] ? String(params.from) : w >= h ? 'left' : 'bottom'
    return [
      { o: 0, inset: HIDDEN[from]! },
      { o: 1, inset: [0, 0, 0, 0] },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left' },
  video: 'exact',
}
