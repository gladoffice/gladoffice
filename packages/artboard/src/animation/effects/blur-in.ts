// SPDX-License-Identifier: Apache-2.0
// Blur in (docs/spec/motion.md, 2.2 and 9.18): from blurred and a little larger to sharp,
// fading in over the first 40 %.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const blurIn: MotionEffect = {
  id: 'blur-in',
  kind: 'entrance',
  duration: 800,
  easing: 'settle',
  params: { blur: 12, from: 1.04 },
  keyframes: ({ params }) => [
    {
      o: 0,
      opacity: 0,
      // the blur budget (1.8): at most 16 px
      blur: Math.min(16, Math.max(0, num(params.blur, 12))),
      scale: Math.min(1.5, Math.max(0.5, num(params.from, 1.04))),
    },
    { o: 0.4, opacity: 1 },
    { o: 1, blur: 0, scale: 1 },
  ],
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'blur costs about three times a frame',
}
