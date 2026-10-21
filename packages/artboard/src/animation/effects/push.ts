// SPDX-License-Identifier: Apache-2.0
// The page camera's push in and pull out (docs/spec/motion.md, 5.1 and 9.7): the page
// scales about its focus (`ox`, `oy`, page px, timeline.ts), each element by its depth,
// at most 6 %; fixed elements stay.
import type { MotionEffect } from '../registry'
import { r3 } from './units'

const push = (id: 'push-in' | 'pull-out', amount: number): MotionEffect => ({
  id,
  kind: 'camera',
  // the automatic sequence plus 4 s, or the page's own time (timeline.ts)
  duration: 6000,
  easing: 'glide',
  params: { amount, ox: 0, oy: 0 },
  keyframes: (ctx) => {
    if (ctx.depth === null) return []
    const s = 1 + Math.min(0.06, Number(ctx.params.amount) * (1 + 0.2 * ctx.depth))
    const cx = ctx.box.x + ctx.box.width / 2
    const cy = ctx.box.y + ctx.box.height / 2
    // scaled about the focus: the element's centre moves away from it
    const pushed = {
      scale: r3(s),
      x: r3((cx - Number(ctx.params.ox)) * (s - 1)),
      y: r3((cy - Number(ctx.params.oy)) * (s - 1)),
    }
    const rest = { scale: 1, x: 0, y: 0 }
    return id === 'push-in'
      ? [
          { o: 0, ...rest },
          { o: 1, ...pushed },
        ]
      : [
          { o: 0, ...pushed },
          { o: 1, ...rest },
        ]
  },
  reduced: 'none',
  // PowerPoint's grow on many shapes looks like a bug (5.4): left out and listed
  pptx: null,
  video: 'exact',
})

export const pushIn = push('push-in', 0.05)
export const pullOut = push('pull-out', 0.06)
