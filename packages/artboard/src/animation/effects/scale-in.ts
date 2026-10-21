// SPDX-License-Identifier: Apache-2.0
// Scale in (docs/spec/motion.md, 2.2): grows from 92 % on a gentle spring, fading in.
import type { MotionEffect } from '../registry'

export const scaleIn: MotionEffect = {
  id: 'scale-in',
  kind: 'entrance',
  // the spring's settle time
  duration: 1010,
  easing: 'spring-gentle',
  params: { from: 0.92 },
  keyframes: ({ params }) => [{ o: 0, opacity: 0, scale: Number(params.from) }],
  reduced: 'fade',
  pptx: { effect: 'zoom', lossy: true },
  video: 'exact',
}
