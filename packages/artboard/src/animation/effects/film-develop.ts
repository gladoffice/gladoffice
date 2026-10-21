// SPDX-License-Identifier: Apache-2.0
// Film develop (docs/spec/motion.md, 2.4 and 9.9): a darkroom print, the image rising out
// of white paper shadows first, under a red safelight that fades out.
import type { MotionEffect } from '../registry'
import { lossy } from './kit'

export const filmDevelop: MotionEffect = {
  id: 'film-develop',
  kind: 'entrance',
  duration: 1800,
  easing: 'settle',
  keyframes: () => [
    { o: 0, opacity: 0, bright: 3, contrast: 0.8, sepia: 0.6, saturate: 2.2, hue: -30 },
    { o: 0.1, opacity: 1 },
    { o: 0.6, sepia: 0, saturate: 1, hue: 0 },
    { o: 1, bright: 1, contrast: 1 },
  ],
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
