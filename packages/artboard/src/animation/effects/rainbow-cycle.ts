// SPDX-License-Identifier: Apache-2.0
// Rainbow cycle (docs/spec/motion.md, 2.9 H): the hue turns once round the wheel each
// period (4 s). A loop; WordArt and kitsch text.
import type { MotionEffect } from '../registry'
import { STOP } from './humour'

export const rainbowCycle: MotionEffect = {
  id: 'rainbow-cycle',
  kind: 'loop',
  duration: 4000,
  easing: 'linear',
  params: { stop: STOP },
  keyframes: () => [
    { o: 0, hue: 0 },
    { o: 1, hue: 360 },
  ],
  reduced: 'none',
  pptx: null,
  video: 'exact',
}
