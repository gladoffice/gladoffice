// SPDX-License-Identifier: Apache-2.0
// Fold up (docs/spec/motion.md, 2.7 and 9.9): the element lies flat and stands up from its
// bottom edge like a pop-up book layer, its light coming up as it faces the viewer.
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const foldUp: MotionEffect = {
  id: 'fold-up',
  kind: 'entrance',
  duration: 1010,
  easing: 'spring-gentle',
  keyframes: () => [
    { o: 0, opacity: 0, sy: 0.17, bright: 0.6 },
    { o: 0.12, opacity: 1 },
    { o: 1, sy: 1, bright: 1 },
  ],
  runtime: () => ({ origin: '50% 100%' }),
  reduced: 'fade',
  // PowerPoint's Basic Swivel is not written yet (9.4): a fly in from the bottom
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact',
}
