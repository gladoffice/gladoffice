// SPDX-License-Identifier: Apache-2.0
// Tap press (docs/spec/motion.md, 2.13 and 9.12): an app's press feedback. An interaction
// on the `hover` trigger that the hooks play on press (pointer down, Enter or Space) and
// back on release; 0 is at rest, so static exports and an unpressed element are as designed.
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { EMPHASIZED } from './transitions-b3'

export const tapPress: MotionEffect = {
  id: 'tap-press',
  kind: 'hover',
  duration: 120,
  easing: EMPHASIZED,
  params: { scale: 0.97 },
  keyframes: ({ params }) => [
    { o: 0, scale: 1 },
    { o: 1, scale: Math.min(1, Math.max(0.9, num(params.scale, 0.97))) },
  ],
  reduced: 'none',
  pptx: null,
  video: 'the element at rest (a video has no pointer)',
}
