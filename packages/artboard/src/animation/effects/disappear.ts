// SPDX-License-Identifier: Apache-2.0
// Disappear (docs/spec/editors.md, Emphasis and exit animations): gone at once.
import type { MotionEffect } from '../registry'

export const disappear: MotionEffect = {
  id: 'disappear',
  kind: 'exit',
  duration: 1,
  easing: 'classic',
  keyframes: () => [{ o: 1, opacity: 0 }],
  reduced: 'final',
  pptx: { effect: 'disappear' },
  video: 'exact',
}
