// SPDX-License-Identifier: Apache-2.0
// Block slam (docs/spec/motion.md, 2.7 and 9.9): a block slides in on its long axis from
// beyond the nearest page edge (or `from`) and stops dead; no fade.
import type { EffectContext, MotionEffect } from '../registry'
import { lossy, sideOf, type Side } from './kit'

/** the side a block comes from: `from`, else the nearer page edge on its long axis */
export function slamSide({ box, page, params }: EffectContext): Side {
  if (params.from !== undefined) return sideOf(params.from)
  if (box.width >= box.height) return box.x + box.width / 2 <= page.width / 2 ? 'left' : 'right'
  return box.y + box.height / 2 <= page.height / 2 ? 'top' : 'bottom'
}

export const blockSlam: MotionEffect = {
  id: 'block-slam',
  kind: 'entrance',
  duration: 600,
  easing: 'reveal',
  keyframes: (ctx) => {
    const { box, page } = ctx
    const side = slamSide(ctx)
    const r = (n: number) => Math.round(n)
    const frame =
      side === 'left'
        ? { x: -r(box.x + box.width) }
        : side === 'right'
          ? { x: r(page.width - box.x) }
          : side === 'top'
            ? { y: -r(box.y + box.height) }
            : { y: r(page.height - box.y) }
    return [{ o: 0, ...frame }]
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'left'),
  video: 'exact',
}
