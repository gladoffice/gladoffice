// SPDX-License-Identifier: Apache-2.0
// Highlighter (docs/spec/motion.md, 2.3): a marker stroke sweeps behind the words in reading
// order, slightly skewed, with a rough end. The runs carry it (animation/marks.ts); it stays.
import type { MotionEffect } from '../registry'

export const highlighter: MotionEffect = {
  id: 'highlighter',
  kind: 'emphasis',
  duration: 600,
  easing: 'reveal',
  // the theme's accent is the default to come (9.7, not built): a marker yellow until then
  params: { color: '#ffe14d', opacity: 0.35, skew: -2 },
  parts: () => ({
    mark: [
      { o: 0, mark: 0 },
      { o: 1, mark: 1 },
    ],
  }),
  reduced: 'final',
  // PowerPoint gets the runs highlighted (pptx-artboard), not swept
  pptx: null,
  video: 'exact',
}
