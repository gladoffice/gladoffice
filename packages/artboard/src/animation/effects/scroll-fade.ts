// SPDX-License-Identifier: Apache-2.0
// Scroll fade (docs/spec/motion.md, 9.11): a hero fades, shrinks and moves away over the
// first `over` viewports of scroll after its band's top passes the viewport's top.
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { r3 } from './units'

export const scrollFade: MotionEffect = {
  id: 'scroll-fade',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  // `y` in px at 1440 wide, scaled with the page; `over` in viewports
  params: { opacity: 0, scale: 0.96, y: -40, over: 0.7 },
  keyframes: (ctx) => [
    { o: 0, opacity: 1, scale: 1, y: 0 },
    {
      o: 1,
      opacity: num(ctx.params.opacity, 0),
      scale: num(ctx.params.scale, 0.96),
      y: r3((num(ctx.params.y, -40) * ctx.page.width) / 1440),
    },
  ],
  reduced: 'none',
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
