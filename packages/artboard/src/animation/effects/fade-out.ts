// SPDX-License-Identifier: Apache-2.0
// Fade out (docs/spec/editors.md, Emphasis and exit animations).
import type { MotionEffect } from '../registry'

export const fadeOut: MotionEffect = {
  id: 'fade-out',
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 1, opacity: 0 }],
  reduced: 'fade',
  pptx: { effect: 'fadeOut' },
  video: 'exact',
}
