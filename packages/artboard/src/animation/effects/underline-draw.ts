// SPDX-License-Identifier: Apache-2.0
// Underline draw (docs/spec/motion.md, 2.3): an underline draws under the text from the
// start, across its lines in reading order. The runs carry it (animation/marks.ts); it stays.
import type { MotionEffect } from '../registry'

export const underlineDraw: MotionEffect = {
  id: 'underline-draw',
  kind: 'emphasis',
  duration: 500,
  easing: 'reveal',
  // `style`: straight, double, hand, stitch, chalk; `width` in em
  params: { style: 'straight', width: 0.06 },
  parts: () => ({
    mark: [
      { o: 0, mark: 0 },
      { o: 1, mark: 1 },
    ],
  }),
  reduced: 'final',
  // PowerPoint gets the runs underlined (pptx-artboard), not drawn
  pptx: null,
  video: 'exact',
}
