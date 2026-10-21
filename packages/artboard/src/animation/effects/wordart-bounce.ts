// SPDX-License-Identifier: Apache-2.0
// WordArt bounce (docs/spec/motion.md, 2.3 H and 9.8): the title drops in on twos and
// bounces off its line, rocking, its hue swept back from the far side of the wheel. As a
// loop it waves (`wave`, a share of its height, once a second) and cycles its hue once a
// period, then stops after 5 s. The text moves as one until text segmentation lands.
import type { MotionEffect } from '../registry'
import { bounce, r2, STOP } from './humour'

export const wordartBounce: MotionEffect = {
  id: 'wordart-bounce',
  kind: 'entrance',
  duration: 900,
  easing: 'linear',
  fps: 12,
  params: { wave: 0.1, stop: STOP },
  sample: (p, { box, params, duration, loop }) => {
    if (loop) {
      const beats = Math.max(1, Math.round(duration / 1000))
      const a = p * beats * 2 * Math.PI
      return {
        y: r2(-Number(params.wave) * box.height * Math.sin(a)),
        rotate: r2(2 * Math.sin(a)),
        hue: r2(360 * p),
      }
    }
    if (p >= 1) return { opacity: 1, y: 0, rotate: 0, hue: 0, squash: 1 }
    // a bouncy spring's settle time fitted to the effect; off the line, never below it
    const { off, squash } = bounce(p * 1.53)
    return {
      opacity: Math.min(1, r2(p * 5)),
      y: r2(-1.2 * box.height * off + ((1 - squash) * box.height) / 2),
      rotate: r2(6 * Math.sin(p * 3 * Math.PI) * (1 - p)),
      hue: r2(180 * (1 - p)),
      squash: r2(squash),
    }
  },
  reduced: 'fade',
  // PowerPoint's Bounce drops and rebounds as this does
  pptx: { effect: 'bounce', lossy: true },
  video: 'exact',
}
