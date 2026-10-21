// SPDX-License-Identifier: Apache-2.0
// Card flip (docs/spec/motion.md, 2.2): the element turns in from edge on about its
// vertical axis (`axis` x: its horizontal one), in perspective, as a card turned face up.
import type { MotionEffect } from '../registry'

export const cardFlip: MotionEffect = {
  id: 'card-flip',
  kind: 'entrance',
  duration: 700,
  easing: 'settle',
  params: { axis: 'y', from: 90 },
  keyframes: ({ box, params }) => {
    const turn = params.axis === 'x' ? 'rx' : 'ry'
    // a perspective four times the card's size: a gentle depth
    const pz = Math.round(4 * Math.max(box.width, box.height, 1))
    return [
      { o: 0, [turn]: Number(params.from) || 90, pz, opacity: 0 },
      { o: 0.3, opacity: 1 },
      { o: 1, [turn]: 0, pz },
    ]
  },
  reduced: 'fade',
  // PowerPoint's Grow & Turn (Basic Swivel is not written yet)
  pptx: { effect: 'flipIn', lossy: true },
  video: 'exact',
}
