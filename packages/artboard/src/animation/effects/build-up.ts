// SPDX-License-Identifier: Apache-2.0
// Build up (docs/spec/motion.md, 2.7 and 9.12): masonry being laid. The element rises out
// of its own bottom edge (clipped there) into place; on a group, its children are laid in
// courses, bands by their bottom edges, lowest first, `stagger` apart (the runtime pieces'
// segments, `co`). `courses` (orders.ts) gives separate elements the same order.
import { cssEasing } from '../easing'
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** a block rising out of its course line: moved down by d % of its height, clipped there */
const rising = (): MotionKeyframe[] => [
  { o: 0, yp: 100, inset: [0, 0, 100, 0] },
  { o: 1, yp: 0, inset: [0, 0, 0, 0] },
]

export const buildUp: MotionEffect = {
  id: 'build-up',
  kind: 'entrance',
  duration: 600,
  easing: 'settle',
  params: { stagger: 120 },
  keyframes: (ctx) => (ctx.type === 'group' ? [] : rising()),
  runtime: (ctx) =>
    ctx.type === 'group'
      ? {
          seg: {
            by: 'parts',
            co: true,
            kf: rising(),
            e: cssEasing('settle')!,
            st: Math.max(0, num(ctx.params.stagger, 120)),
            d: 600,
          },
        }
      : {},
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact; a group: its parts by course',
}
