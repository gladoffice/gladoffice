// SPDX-License-Identifier: Apache-2.0
// Shared numbers of the batch 1 effects (docs/spec/motion.md, 9.7).

/** distances are written for a page whose short side is 1080 px and scale with it */
export const pageUnit = (page: { width: number; height: number }) =>
  Math.min(page.width, page.height) / 1080 || 1

/** rounded to 1/1000, so compiled keyframes stay small and stable */
export const r3 = (n: number) => Math.round(n * 1000) / 1000 || 0

/** the element strokes as SVG geometry (lines, connectors, shapes) that is not a drawn kind */
export const stroked = (ctx: { type: string; drawn?: true }) =>
  (ctx.type === 'line' || ctx.type === 'shape') && !ctx.drawn
