// SPDX-License-Identifier: Apache-2.0
// Grow/Shrink (docs/spec/editors.md, Emphasis and exit animations): plays and returns to the
// element as it is.
import type { MotionEffect } from '../registry'

export const grow: MotionEffect = {
  id: 'grow',
  kind: 'emphasis',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 0.5, scale: 1.5 }],
  reduced: 'none',
  pptx: { effect: 'grow' },
  video: 'exact',
}
