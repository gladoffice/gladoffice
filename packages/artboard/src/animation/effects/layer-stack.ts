// SPDX-License-Identifier: Apache-2.0
// Layer stack (docs/spec/motion.md, 2.7 and 9.7): a paper layer settles onto the page from
// a little above it, its lifted shadow landing with it. The choreography orders the layers
// back to front.
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const layerStack: MotionEffect = {
  id: 'layer-stack',
  kind: 'entrance',
  duration: 700,
  easing: 'settle',
  keyframes: () => [
    { o: 0, opacity: 0, scale: 1.06, y: -12, shadow: [18, 24, 0.28] },
    { o: 0.4, opacity: 1 },
    { o: 1, scale: 1, y: 0, shadow: [0, 0, 0] },
  ],
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
