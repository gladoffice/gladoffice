// SPDX-License-Identifier: Apache-2.0
// Scroll value (docs/spec/motion.md, 9.11): a text's first number or time reads `from` at
// the start of its window and as written at its end (countup.ts valueFrames); over its
// band's passage, the whole page, or its pin.
import type { MotionEffect } from '../registry'

export const scrollValue: MotionEffect = {
  id: 'scroll-value',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  params: { from: 0, over: 'section' },
  reduced: 'none',
  pptx: null,
  video: 'the value for the scroll position of each frame in a scripted scroll',
}
