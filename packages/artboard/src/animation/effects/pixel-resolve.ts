// SPDX-License-Identifier: Apache-2.0
// Pixel resolve (docs/spec/motion.md, 2.6 and 9.17): a low-resolution picture resolves.
// The element is pixelated in blocks of `from` px, halving each step to none (`steps`
// holds). The renderer draws one SVG pixelation filter a step (MotionParts, with the
// carve's ids `gc-<id>-<k>`); the frame field `carve` steps through them, as carve's does.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** the steps and each pixelated step's block size, px (the last step shows the element) */
export function pixelBlocks(params: Record<string, unknown>): number[] {
  const steps = Math.max(2, Math.min(8, Math.round(num(params.steps, 6))))
  const from = Math.max(2, Math.min(128, num(params.from, 32)))
  return Array.from({ length: steps - 1 }, (_, k) => Math.max(2, Math.round(from / 2 ** k)))
}

export const pixelResolve: MotionEffect = {
  id: 'pixel-resolve',
  kind: 'entrance',
  duration: 900,
  easing: 'steps(1,end)',
  params: { from: 32, steps: 6 },
  keyframes: ({ params }) => {
    const blocks = pixelBlocks(params)
    const n = blocks.length + 1
    return [
      ...blocks.map((_, k) => ({ o: Math.round((k / n) * 1e4) / 1e4, carve: k })),
      { o: Math.round(((n - 1) / n) * 1e4) / 1e4, carve: -1 },
      { o: 1, carve: -1 },
    ]
  },
  reduced: 'fade',
  // PowerPoint's Dissolve In is not written yet (9.4)
  pptx: lossy('fade'),
  video: 'the pixelation filter per step (an SVG filter: drawn from the player frame by frame)',
}
