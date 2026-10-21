// SPDX-License-Identifier: Apache-2.0
// Spin (docs/spec/editors.md, Emphasis and exit animations): one full turn.
import type { MotionEffect } from '../registry'

export const spin: MotionEffect = {
  id: 'spin',
  kind: 'emphasis',
  duration: 1000,
  easing: 'classic',
  keyframes: () => [{ o: 1, rotate: 360 }],
  reduced: 'none',
  pptx: { effect: 'spin' },
  video: 'exact',
}
