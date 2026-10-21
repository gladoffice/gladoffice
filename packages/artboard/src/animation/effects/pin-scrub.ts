// SPDX-License-Identifier: Apache-2.0
// Pin scrub (docs/spec/motion.md, 9.10): a section stays at the viewport's top for
// `length` viewports of scroll while its children's scroll steps play in their slices;
// the page below moves down by that distance (scroll.ts).
import type { MotionEffect } from '../registry'

export const pinScrub: MotionEffect = {
  id: 'pin-scrub',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  params: { length: 2 },
  reduced: 'none',
  pptx: null,
  video: 'the section holds still while a scripted scroll passes its length',
}
