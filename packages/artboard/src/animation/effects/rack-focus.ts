// SPDX-License-Identifier: Apache-2.0
// Rack focus (docs/spec/motion.md, 9.38): the lens is on the far layer and pulls to the page
// plane; each element is blurred by how far its depth is from the focus.
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { baked } from './kit-b2'
import { r3 } from './units'

export const rackFocus: MotionEffect = {
  id: 'rack-focus',
  kind: 'camera',
  duration: 1200,
  easing: 'linear',
  // `amount`: the blur of a layer one depth out of focus, as a share of the page width
  params: { amount: 0.005 },
  keyframes: ({ depth, params, page, box, type }) => {
    if (depth === null) return []
    const most = Math.max(0, num(params.amount, 0.005)) * page.width
    return baked(16, 'glide', (q) => {
      const blur = r3(Math.abs(depth - (q - 1)) * most)
      if (type !== 'image' || depth >= 0) return { blur }
      // a far picture grows under its frame, so the blur leaves no soft edge round it
      const scale = r3(1 + (4 * blur) / Math.max(1, Math.min(box.width, box.height)))
      const inset = r3(50 - 50 / scale)
      return { blur, scale, inset: [inset, inset, inset, inset] }
    })
  },
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
