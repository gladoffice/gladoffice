// SPDX-License-Identifier: Apache-2.0
// Scroll theme (docs/spec/motion.md, 9.10): once a section's top passes the viewport's
// centre, the page's background takes the section's colour (a palette colour); with
// `blend`, mixed in by scroll. The colour is scroll.ts's.
import type { MotionEffect } from '../registry'

export const scrollTheme: MotionEffect = {
  id: 'scroll-theme',
  kind: 'scroll',
  duration: 1000,
  easing: 'linear',
  params: { color: '', blend: false },
  reduced: 'none',
  pptx: null,
  video: 'the page colour of the section at the viewport centre in a scripted scroll',
}
