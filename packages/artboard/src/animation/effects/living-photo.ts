// SPDX-License-Identifier: Apache-2.0
// Living Photo's clock (docs/spec/living-photo.md, 2): a loop on a picture whose box the
// Living Photo runtime draws for the step's clock (pieces.ts, living-runtime.ts). The
// keyframes only carry the loop's phase; everything static shows the still (living-still.ts).
import { livingPlan } from '@gladoffice/living-photo'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import type { MotionEffect } from '../registry'
import { fnv1a } from '../random'

export const livingPhoto: MotionEffect = {
  id: 'living-photo',
  kind: 'loop',
  duration: 15000,
  easing: 'linear',
  params: { still: 0 },
  keyframes: () => [
    { o: 0, ph: 0 },
    { o: 1, ph: 1 },
  ],
  // a picture only, and only with the switch on: off, the picture stays a plain picture
  runtime: (ctx) =>
    FEATURE_LIVING && ctx.image?.src
      ? {
          lp: livingPlan(ctx.image.living, {
            src: ctx.image.src,
            crop: ctx.image.crop,
            period: ctx.duration,
            still: Number(ctx.params.still) || 0,
            // the element's id hashed, as livingSeed (living.ts)
            seed: fnv1a(ctx.id ?? ''),
          }),
        }
      : {},
  reduced: 'none',
  // no effect of PowerPoint's: its export makes the picture a looping clip (living-pptx.ts)
  pptx: null,
  video: 'a layer that draws its own frames: livingRuntime().frame(plan, w, h, t) (spec 5)',
}
