// SPDX-License-Identifier: Apache-2.0
// Fade (docs/spec/motion.md, 2.1): kept from the first player, the same look.
import type { MotionEffect } from '../registry'

export const fade: MotionEffect = {
  id: 'fade',
  kind: 'entrance',
  duration: 500,
  easing: 'ease-out',
  keyframes: () => [{ o: 0, opacity: 0 }],
  reduced: 'fade',
  pptx: { effect: 'fade' },
  video: 'exact',
}
