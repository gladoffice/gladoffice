// SPDX-License-Identifier: Apache-2.0
/**
 * The page transitions a `.glad` file may name (docs/format/glad.md, Animation and time):
 * the reader keeps a transition with one of these effects and drops any other. A list of
 * names only, so the reader loads no motion code (the effects themselves are
 * animation/effects/transitions.ts, docs/spec/motion.md).
 */
export const GLAD_TRANSITIONS: ReadonlySet<string> = new Set([
  ...['fade', 'push', 'zoom', 'wipe', 'split', 'circle', 'cover', 'uncover', 'dissolve'],
  ...['random', 'morph'],
  // batch 1 (docs/spec/motion.md, 9.7)
  ...['parallax-push', 'brush-wipe', 'plate-slide', 'eraser-wipe', 'grid-push'],
  // the kitsch family's
  ...['checkerboard', 'blinds-tr', 'newsflash'],
  // batch 2 (docs/spec/motion.md, 2.11)
  ...['zoom-through', 'page-curl', 'curtains', 'ripple', 'gallery', 'conveyor', 'cube'],
  ...['press', 'pop-up-page', 'ink-wipe', 'torn-paper', 'seam', 'shutter', 'pixel-dissolve'],
  ...['scroll-roll', 'whip-pan'],
  // batch 3 (docs/spec/motion.md, 9.12)
  ...['shared-axis', 'container-transform', 'fade-through', 'film-burn'],
])
