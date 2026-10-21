// SPDX-License-Identifier: Apache-2.0
// Wipe (docs/spec/motion.md, 2.1): the element is uncovered from one side, `from` the left
// by default.
import type { MotionEffect } from '../registry'

/** inset(top right bottom left) that hides the element, uncovered from each side */
export const HIDDEN_FROM: Record<string, [number, number, number, number]> = {
  left: [0, 100, 0, 0],
  right: [0, 0, 0, 100],
  top: [0, 0, 100, 0],
  bottom: [100, 0, 0, 0],
}

export const wipe: MotionEffect = {
  id: 'wipe',
  kind: 'entrance',
  duration: 700,
  easing: 'classic',
  params: { from: 'left' },
  keyframes: ({ params }) => [
    { o: 0, inset: HIDDEN_FROM[String(params.from)] ?? HIDDEN_FROM.left! },
    { o: 1, inset: [0, 0, 0, 0] },
  ],
  reduced: 'fade',
  // PowerPoint's wipe comes from the bottom unless a side is written (pptx-mapping.md)
  pptx: { effect: 'wipe' },
  video: 'exact',
}
