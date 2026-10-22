// SPDX-License-Identifier: Apache-2.0
// Stomp (docs/spec/motion.md, 2.7 and 9.17): neo-brutal landing. Three held frames from
// 130 % to 112 % to its size, with a hard shadow of 12, 8, then 4 px (`hard`); the page
// jolts 3 px down on the landing frame; at the end the shadow is the element's own.
import type { MotionEffect } from '../registry'

export const stomp: MotionEffect = {
  id: 'stomp',
  kind: 'entrance',
  duration: 450,
  easing: 'steps(1,end)',
  keyframes: () => [
    { o: 0, scale: 1.3, hard: 12, shake: [0, 0] },
    { o: 0.3333, scale: 1.12, hard: 8, shake: [0, 0] },
    { o: 0.6667, scale: 1, hard: 4, shake: [0, 3] },
    { o: 1, scale: 1, hard: 0, shake: [0, 0] },
  ],
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
