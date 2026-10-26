// SPDX-License-Identifier: Apache-2.0
// Scroll scrub (docs/spec/motion.md, 9.11): an entrance or emphasis (`of`) played by the
// scroll over a slice of its band's passage, or of its pin's progress inside a pinned
// section. Its keyframes are `of`'s, compiled for the element (scrub.ts).
import type { MotionEffect } from '../registry'

export const scrollScrub: MotionEffect = {
  id: 'scroll-scrub',
  kind: 'scroll',
  // a nominal run: the scroll sets its time
  duration: 1000,
  easing: 'linear',
  // `from` and `to`: shares of the band's passage (inside a pin: of the pin; `to` 1 there)
  params: { of: 'fade', from: 0, to: 0.5, over: 'section' },
  reduced: 'none',
  pptx: null,
  video: 'scroll progress is a function of the frame time in a scripted scroll',
}
