// SPDX-License-Identifier: Apache-2.0
// Rotate loop (docs/spec/motion.md, 2.9): one slow turn a period; `steps` ticks in twelve.
import type { MotionEffect } from '../registry'

export const rotateLoop: MotionEffect = {
  id: 'rotate-loop',
  kind: 'loop',
  duration: 24000,
  easing: ({ params }) => (params.steps ? 'steps(12,end)' : 'linear'),
  params: { steps: false },
  keyframes: () => [
    { o: 0, rotate: 0 },
    { o: 1, rotate: 360 },
  ],
  reduced: 'none',
  pptx: { effect: 'spin', lossy: true },
  video: 'exact',
}
