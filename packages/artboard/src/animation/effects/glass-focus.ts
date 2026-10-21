// SPDX-License-Identifier: Apache-2.0
// Glass focus (docs/spec/motion.md, 2.7 and 9.9): a glass panel rises 16 px while its own
// backdrop blur grows from none (a panel without one only rises and fades in).
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const glassFocus: MotionEffect = {
  id: 'glass-focus',
  kind: 'entrance',
  duration: 700,
  easing: 'settle',
  keyframes: () => [
    { o: 0, opacity: 0, y: 16 },
    { o: 0.5, opacity: 1 },
    { o: 1, y: 0 },
  ],
  runtime: ({ easing }) => ({
    sty: { p: 'backdropFilter', e: cssEasing(easing ?? 'settle') ?? 'linear' },
  }),
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'backdrop blur is drawn by blurring the layers behind',
}
