// SPDX-License-Identifier: Apache-2.0
// Route draw (docs/spec/motion.md, 2.5): a route or rail draws from its start while a
// follower (MotionParts: a dot or a pin) rides its head, eased over the whole run; nodes
// along it follow with `sync` (timeline.ts). Elements without a stroke wipe from the start.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { pathFrames } from './path'
import { r3, stroked } from './units'

export const routeDraw: MotionEffect = {
  id: 'route-draw',
  kind: 'entrance',
  duration: 1600,
  easing: 'glide',
  curve: true,
  params: { follower: 'dot' },
  keyframes: (ctx) =>
    stroked(ctx) && ctx.route
      ? []
      : [
          { o: 0, inset: [0, 100, 0, 0] },
          { o: 1, inset: [0, 0, 0, 0] },
        ],
  parts: (ctx) => {
    if (!stroked(ctx) || !ctx.route) return {}
    const places = pathFrames(ctx.route, 48)
    const start = places[0]!.p
    const n = places.length - 1
    const follower: MotionKeyframe[] = places.map(({ o, p: pt }) => ({
      o,
      x: r3(pt.x - start.x),
      y: r3(pt.y - start.y),
    }))
    // it comes with the line and goes once the line is drawn
    follower[0] = { ...follower[0]!, opacity: 0 }
    follower[2] = { ...follower[2]!, opacity: 1 }
    follower[n - 2] = { ...follower[n - 2]!, opacity: 1 }
    follower[n] = { ...follower[n]!, opacity: 0 }
    return {
      stroke: [
        { o: 0, draw: 0 },
        { o: 1, draw: 1 },
      ],
      ...(ctx.params.follower === 'none' ? {} : { follower }),
    }
  },
  reduced: 'final',
  // the rail as a wipe; the follower is left out
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'exact',
}
