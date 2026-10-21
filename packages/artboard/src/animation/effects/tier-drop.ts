// SPDX-License-Identifier: Apache-2.0
// Tier drop (docs/spec/motion.md, 2.7 H): a tier-list card drops from above the page into
// its row on twos, bounces off it (never below), squashes as it lands and settles; the
// worst row's cards (`wobble`) rock until the end.
import type { MotionEffect } from '../registry'
import { bounce, r2 } from './humour'

export const tierDrop: MotionEffect = {
  id: 'tier-drop',
  kind: 'entrance',
  // the bouncy spring's settle time
  duration: 1530,
  easing: 'linear',
  fps: 12,
  params: { wobble: false },
  sample: (p, { box, params }) => {
    if (p >= 1) return { opacity: 1, y: 0, squash: 1, rotate: 0 }
    // the spring's own time, fitted to the effect's duration
    const s = p * 1.53
    const fall = box.y + box.height + 40
    // off the row, squashed as it lands (its bottom on the row)
    const { off, squash } = bounce(s)
    const landed = p > 0.35
    const rotate = params.wobble && landed ? 4 * Math.sin(p * Math.PI * 10) * (1 - p) : 0
    return {
      opacity: 1,
      y: r2(-off * fall + ((1 - squash) * box.height) / 2),
      squash: r2(squash),
      rotate: r2(rotate),
    }
  },
  reduced: 'fade',
  // PowerPoint's Bounce: its own drop and rebound
  pptx: { effect: 'bounce', lossy: true },
  video: 'exact',
}
