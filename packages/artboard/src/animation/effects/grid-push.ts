// SPDX-License-Identifier: Apache-2.0
// Grid push, the entrance form (docs/spec/motion.md, 9.9): the element's `columns` rise
// into place one after another, `stagger` ms apart, as one clip. The page transition of
// the same name is another effect.
import { easing } from '../easing'
import type { MotionEffect } from '../registry'
import { num, slatPolygon, wipeFrom } from './kit'

export const gridPush: MotionEffect = {
  id: 'grid-push',
  kind: 'entrance',
  duration: 800,
  easing: 'linear',
  params: { columns: 4, stagger: 60 },
  sample: (p, ctx) => {
    const n = Math.max(1, Math.min(12, Math.round(num(ctx.params.columns, 4))))
    const D = Math.max(1, ctx.duration)
    const st = Math.min(num(ctx.params.stagger, 60), (D * 0.6) / Math.max(1, n - 1))
    const d = D - st * (n - 1)
    const ease = easing('reveal')
    const t = p * D
    return {
      polygon: slatPolygon(n, false, (i) => ease(Math.min(1, Math.max(0, (t - i * st) / d)))),
    }
  },
  reduced: 'fade',
  pptx: wipeFrom('bottom'),
  video: 'exact',
}
