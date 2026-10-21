// SPDX-License-Identifier: Apache-2.0
// Pulse (docs/spec/editors.md, Emphasis and exit animations): plays and returns to the
// element as it is.
import type { MotionEffect } from '../registry'

export const pulse: MotionEffect = {
  id: 'pulse',
  kind: 'emphasis',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 0.5, scale: 1.1 }],
  reduced: 'none',
  pptx: { effect: 'pulse' },
  video: 'exact',
}
