// SPDX-License-Identifier: Apache-2.0
// Scale in (docs/spec/motion.md, 2.2): grows from 92 % on a gentle spring, fading in; with
// `rotate`, it turns from that many degrees too (9.26).
import type { MotionEffect } from '../registry'
import { num } from './kit'

export const scaleIn: MotionEffect = {
  id: 'scale-in',
  kind: 'entrance',
  // the spring's settle time
  duration: 1010,
  easing: 'spring-gentle',
  params: { from: 0.92, rotate: 0 },
  keyframes: ({ params }) => {
    const rotate = num(params.rotate, 0)
    return [{ o: 0, opacity: 0, scale: num(params.from, 0.92), ...(rotate ? { rotate } : {}) }]
  },
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
