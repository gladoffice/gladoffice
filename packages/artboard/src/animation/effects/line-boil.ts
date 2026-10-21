// SPDX-License-Identifier: Apache-2.0
// Line boil (docs/spec/motion.md, 2.5): the outline wobbles between `frames` seeded
// displacements at `fps`, as hand-drawn animation boils. The renderer defines one SVG
// turbulence filter per frame (MotionParts); the frames switch without easing.
import type { MotionEffect } from '../registry'

export const lineBoil: MotionEffect = {
  id: 'line-boil',
  kind: 'loop',
  // `frames` at `fps`: one period
  duration: 300,
  easing: 'steps(1,end)',
  params: { amount: 1.5, fps: 10, frames: 3 },
  keyframes: ({ params }) => {
    const n = Math.max(2, Math.min(6, Math.round(Number(params.frames)) || 3))
    return [...Array.from({ length: n }, (_, i) => ({ o: i / n, boil: i })), { o: 1, boil: n - 1 }]
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
