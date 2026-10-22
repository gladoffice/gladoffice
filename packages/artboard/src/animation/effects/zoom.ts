// SPDX-License-Identifier: Apache-2.0
// Zoom (docs/spec/motion.md, 2.1): grows from `from` (0.6, as it always has) while fading in.
import type { MotionEffect } from '../registry'
import { num } from './kit'

export const zoom: MotionEffect = {
  id: 'zoom',
  kind: 'entrance',
  duration: 700,
  easing: 'classic',
  params: { from: 0.6 },
  keyframes: ({ params }) => [{ o: 0, opacity: 0, scale: num(params.from, 0.6) }],
  reduced: 'fade',
  pptx: { effect: 'zoom' },
  video: 'exact',
}
