// SPDX-License-Identifier: Apache-2.0
// Spotlight (docs/spec/motion.md, 2.4 and 9.9): darkness, then a soft pool of light opens on
// the subject (`x`, `y` in % of the box) and widens to the whole picture.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const spotlight: MotionEffect = {
  id: 'spotlight',
  kind: 'entrance',
  duration: 1400,
  // `reveal` had it 80 % open by 350 ms (9.26)
  easing: 'glide',
  params: { x: 50, y: 45, feather: 30 },
  // sampled: a gradient mask changes as a whole, frame by frame
  sample: (p, { box, params }) => {
    const cx = num(params.x, 50)
    const cy = num(params.y, 45)
    const feather = Math.min(90, Math.max(0, num(params.feather, 30)))
    const w = box.width
    const h = box.height
    const far = Math.max(
      Math.hypot((cx / 100) * w, (cy / 100) * h),
      Math.hypot(w - (cx / 100) * w, (cy / 100) * h),
      Math.hypot((cx / 100) * w, h - (cy / 100) * h),
      Math.hypot(w - (cx / 100) * w, h - (cy / 100) * h),
    )
    // fully lit at the end: the soft edge lies past the farthest corner
    const r = (far / (1 - feather / 100) + 2) * p
    return { spot: [Math.round(r * 100) / 100, cx, cy, feather] }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
