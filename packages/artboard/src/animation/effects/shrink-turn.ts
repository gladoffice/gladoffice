// SPDX-License-Identifier: Apache-2.0
// Shrink and turn (docs/spec/editors.md, Emphasis and exit animations).
import type { MotionEffect } from '../registry'

export const shrinkTurn: MotionEffect = {
  id: 'shrink-turn',
  kind: 'exit',
  duration: 500,
  easing: 'classic',
  keyframes: () => [{ o: 1, opacity: 0, scale: 0.1, rotate: -90 }],
  reduced: 'fade',
  pptx: { effect: 'shrinkTurn' },
  video: 'exact',
}
