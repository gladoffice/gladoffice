// SPDX-License-Identifier: Apache-2.0
// Draw on (docs/spec/motion.md, 2.5): a line's or a shape's stroke draws along its length,
// then its fill fades in over the last `fill` ms. Drawn line kinds (filled outlines) and
// other elements wipe from their start.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { r3, stroked } from './units'

export const drawOn: MotionEffect = {
  id: 'draw-on',
  kind: 'entrance',
  duration: 1000,
  easing: 'glide',
  // ms the fill takes to fade in once the stroke is drawn
  params: { fill: 200 },
  keyframes: (ctx) =>
    stroked(ctx)
      ? []
      : [
          { o: 0, inset: [0, 100, 0, 0] },
          { o: 1, inset: [0, 0, 0, 0] },
        ],
  parts: (ctx): Record<string, MotionKeyframe[]> => {
    if (!stroked(ctx)) return {}
    const at = r3(Math.max(0.5, 1 - Number(ctx.params.fill) / Math.max(1, ctx.duration)))
    return {
      stroke: [
        { o: 0, draw: 0 },
        { o: at, draw: 1 },
      ],
      fill: [
        { o: 0, fill: 0 },
        { o: at, fill: 0 },
        { o: 1, fill: 1 },
      ],
    }
  },
  // the finished line (1.5)
  reduced: 'final',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
