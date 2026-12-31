// SPDX-License-Identifier: Apache-2.0
// Count up (docs/spec/editors.md, Count up): the figure fades in over the first fifth while
// its number rolls from 0 with the step's easing (the text frames come from countup.ts).
// PowerPoint fades it in. With `params.kf`, a JSON list of texts, it shows those one after
// another in equal parts of the run instead (docs/spec/data-film.md, The engine); `kf` since a
// file's parameters of other names hold 200 characters (params.ts).
import type { MotionEffect } from '../registry'

export const countUp: MotionEffect = {
  id: 'count-up',
  kind: 'entrance',
  duration: 1200,
  easing: 'classic',
  keyframes: ({ params, duration }) => [
    { o: 0, opacity: 0 },
    // a list runs for as long as a film's chart: its text is there soon
    { o: params.kf === undefined ? 0.2 : Math.min(0.2, 250 / Math.max(1, duration)), opacity: 1 },
  ],
  reduced: 'fade',
  pptx: { effect: 'fade', lossy: true },
  video: 'its glyphs set as countFrame lays them out, one number per 1/60 s of its run',
}
