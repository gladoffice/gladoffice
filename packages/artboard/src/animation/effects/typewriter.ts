// SPDX-License-Identifier: Apache-2.0
// Typewriter (docs/spec/motion.md, 2.1): the text is uncovered in one step per character
// (4 to 80 steps). PowerPoint plays a wipe.
import type { MotionEffect } from '../registry'

export const typewriter: MotionEffect = {
  id: 'typewriter',
  kind: 'entrance',
  duration: 1200,
  easing: ({ text }) => `steps(${Math.max(4, Math.min(80, (text ?? '').length))},end)`,
  keyframes: () => [
    { o: 0, inset: [0, 100, 0, 0] },
    { o: 1, inset: [0, 0, 0, 0] },
  ],
  reduced: 'fade',
  pptx: { effect: 'wipe', lossy: true },
  video: 'exact',
}
