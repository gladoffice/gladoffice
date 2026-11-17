// SPDX-License-Identifier: Apache-2.0
// Count up (docs/spec/editors.md, Count up): the figure fades in over the first fifth while
// its number rolls from 0 with the step's easing (the text frames come from countup.ts).
// PowerPoint fades it in.
import type { MotionEffect } from '../registry'

export const countUp: MotionEffect = {
  id: 'count-up',
  kind: 'entrance',
  duration: 1200,
  easing: 'classic',
  keyframes: () => [
    { o: 0, opacity: 0 },
    { o: 0.2, opacity: 1 },
  ],
  reduced: 'fade',
  pptx: { effect: 'fade', lossy: true },
  video: 'its glyphs set as countFrame lays them out, one number per 1/60 s of its run',
}
