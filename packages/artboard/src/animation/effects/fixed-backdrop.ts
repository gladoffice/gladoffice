// SPDX-License-Identifier: Apache-2.0
// Fixed backdrop (docs/spec/motion.md, 9.10): an element that stays at its place on the
// screen while its span (the whole page, or its band) scrolls by; a backdrop under
// panels, or a gauge. The sticking is scroll.ts.
import type { MotionEffect } from '../registry'

export const fixedBackdrop: MotionEffect = {
  id: 'fixed-backdrop',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  params: { span: 'page' },
  reduced: 'none',
  pptx: null,
  video: 'the element keeps its place on the screen in a scripted scroll',
}
