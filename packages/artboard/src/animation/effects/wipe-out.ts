// SPDX-License-Identifier: Apache-2.0
// Wipe out (docs/spec/editors.md, Emphasis and exit animations): covered from the left.
import type { MotionEffect } from '../registry'

export const wipeOut: MotionEffect = {
  id: 'wipe-out',
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  keyframes: () => [
    { o: 0, inset: [0, 0, 0, 0] },
    { o: 1, inset: [0, 0, 0, 100] },
  ],
  reduced: 'fade',
  pptx: { effect: 'wipeOut', direction: 'left' },
  video: 'exact',
}
