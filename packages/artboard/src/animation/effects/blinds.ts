// SPDX-License-Identifier: Apache-2.0
// Blinds (docs/spec/motion.md, 2.4 and 9.9): `slats` bands open one after another,
// `stagger` ms apart, as one clip.
import { easing } from '../easing'
import type { MotionEffect } from '../registry'
import { num, slatPolygon, wipeFrom } from './kit'

export const blinds: MotionEffect = {
  id: 'blinds',
  kind: 'entrance',
  duration: 900,
  // the time runs linearly; each slat opens with `reveal`
  easing: 'linear',
  params: { slats: 8, axis: 'horizontal', stagger: 40 },
  sample: (p, ctx) => {
    const n = Math.max(1, Math.min(24, Math.round(num(ctx.params.slats, 8))))
    const D = Math.max(1, ctx.duration)
    const st = Math.min(num(ctx.params.stagger, 40), (D * 0.6) / Math.max(1, n - 1))
    const d = D - st * (n - 1)
    const ease = easing('reveal')
    const t = p * D
    return {
      polygon: slatPolygon(n, ctx.params.axis !== 'vertical', (i) =>
        ease(Math.min(1, Math.max(0, (t - i * st) / d))),
      ),
    }
  },
  reduced: 'fade',
  // PowerPoint's Blinds preset is not written yet (9.4): a wipe
  pptx: wipeFrom(),
  video: 'exact',
}
