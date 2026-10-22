// SPDX-License-Identifier: Apache-2.0
// Line boil (docs/spec/motion.md, 2.5): the outline wobbles between `frames` seeded
// displacements at `fps`, as hand-drawn animation boils. The renderer defines one SVG
// turbulence filter per frame (MotionParts); the frames switch without easing.
import type { MotionEffect } from '../registry'
import { num } from './kit'

/** how many displacements it boils between (2 to 6) */
const framesOf = (v: unknown) => Math.max(2, Math.min(6, Math.round(num(v, 3))))

export const lineBoil: MotionEffect = {
  id: 'line-boil',
  kind: 'loop',
  // `frames` at `fps`: one period
  duration: 300,
  easing: 'steps(1,end)',
  params: { amount: 1.5, fps: 10, frames: 3 },
  // one period is its frames at its rate (fps 1 to 30)
  period: ({ params }) =>
    Math.round((framesOf(params.frames) / Math.max(1, Math.min(30, num(params.fps, 10)))) * 1000),
  keyframes: ({ params }) => {
    const n = framesOf(params.frames)
    return [...Array.from({ length: n }, (_, i) => ({ o: i / n, boil: i })), { o: 1, boil: n - 1 }]
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
