// SPDX-License-Identifier: Apache-2.0
// Zoom out (docs/spec/editors.md, Emphasis and exit animations): shrinks to 0.6, fading.
import type { MotionEffect } from '../registry'

export const zoomOut: MotionEffect = {
  id: 'zoom-out',
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 1, opacity: 0, scale: 0.6 }],
  reduced: 'fade',
  pptx: { effect: 'zoomOut' },
  video: 'exact',
}
