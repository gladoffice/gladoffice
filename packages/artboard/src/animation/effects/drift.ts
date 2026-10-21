// SPDX-License-Identifier: Apache-2.0
// Camera drift (docs/spec/motion.md, 5.1): the page's camera slides slowly; each element
// moves by its depth around the page plane (text, at depth 0, stays still), so near and
// far layers part. Far pictures pan inside their own frame (depth.ts cover).
import { cover } from '../depth'
import type { MotionEffect } from '../registry'

/** where the camera travels: a unit vector per direction */
export const DRIFT_DIRECTIONS: Record<string, [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  up: [0, -1],
  down: [0, 1],
}

export const drift: MotionEffect = {
  id: 'drift',
  kind: 'camera',
  // the automatic sequence plus 4 s, or the page's own time (timeline.ts)
  duration: 6000,
  easing: 'glide',
  // `amount`: the move of a layer at depth ±1, as a share of the page width
  params: { amount: 0.01, direction: 'right' },
  keyframes: (ctx) => {
    if (!ctx.depth) return []
    const [vx, vy] = DRIFT_DIRECTIONS[String(ctx.params.direction)] ?? [1, 0]
    const distance = Number(ctx.params.amount) * ctx.page.width * ctx.depth
    const x = Math.round(-vx * distance * 1000) / 1000 || 0
    const y = Math.round(-vy * distance * 1000) / 1000 || 0
    const el = { ...ctx.box, type: ctx.type }
    const rest = cover(el, ctx.depth, 0, 0)
    return [
      { o: 0, x: 0, y: 0, ...rest },
      { o: 1, x, y, ...cover(el, ctx.depth, x, y) },
    ]
  },
  reduced: 'none',
  // one motion path per depth layer, three layers at most (pptx-artboard cameraPaths)
  pptx: { effect: 'motionPath', lossy: true },
  video: 'exact',
}
