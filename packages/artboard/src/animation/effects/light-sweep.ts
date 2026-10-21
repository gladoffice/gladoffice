// SPDX-License-Identifier: Apache-2.0
// Light sweep (docs/spec/motion.md, 2.4 and 9.9): a studio strobe, the exposure settling
// from bright while a soft specular band crosses the picture.
import { cssEasing } from '../easing'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

export const lightSweep: MotionEffect = {
  id: 'light-sweep',
  kind: 'entrance',
  duration: 1100,
  easing: 'settle',
  params: { angle: 20, band: 18 },
  keyframes: () => [
    { o: 0, opacity: 0, bright: 1.6 },
    { o: 0.15, opacity: 1 },
    { o: 1, bright: 1 },
  ],
  runtime: ({ params }) => {
    const angle = 90 + num(params.angle, 20)
    const half = Math.min(40, Math.max(2, num(params.band, 18))) / 6
    return {
      ov: [
        {
          // the band in the middle of a gradient three boxes wide, slid across the box
          st:
            `inset:0;mix-blend-mode:screen;background-repeat:no-repeat;background-size:300% 100%;` +
            `background-image:linear-gradient(${angle}deg,transparent ${50 - half}%,rgba(255,255,255,.6) 50%,transparent ${50 + half}%)`,
          kf: [
            { offset: 0, backgroundPosition: '0% 0', easing: cssEasing('glide')! },
            { offset: 1, backgroundPosition: '100% 0' },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
