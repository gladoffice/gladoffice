// SPDX-License-Identifier: Apache-2.0
// Focus in (docs/spec/motion.md, 2.4): a rack focus, from blurred and bright to sharp.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const focusIn: MotionEffect = {
  id: 'focus-in',
  kind: 'entrance',
  duration: 900,
  easing: 'settle',
  params: { blur: 14, brightness: 1.15 },
  keyframes: ({ params }) => [
    {
      o: 0,
      opacity: 0,
      blur: Math.min(16, num(params.blur, 14)),
      bright: num(params.brightness, 1.15),
    },
    { o: 0.35, opacity: 1 },
    { o: 1, blur: 0, bright: 1 },
  ],
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'blur costs about three times a frame',
}
