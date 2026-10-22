// SPDX-License-Identifier: Apache-2.0
// The material reveals (docs/spec/motion.md, 2.6 and 9.9): one mask engine (../material.ts),
// a pattern per medium. The element's own animation steps through the frames of a mask
// sprite the runtime draws once; over the page's mask budget, a wipe plays instead.
import { easing } from '../easing'
import type { MotionEffect, ParamValue, PptxMapping } from '../registry'
import { lossy, num, sideOf, wipeFrom } from './kit'

/** mask frames a second, and the fewest and most frames of a run */
const MASK_FPS = 15
/** the mask's longest side, px */
export const MASK_SIDE = 160

/** how many frames a mask of a run of `duration` ms has */
export const maskFrames = (duration: number) =>
  Math.max(6, Math.min(24, Math.round((duration / 1000) * MASK_FPS)))

const material = (
  id: string,
  duration: number,
  ease: string,
  params: Record<string, ParamValue>,
  pptx: PptxMapping,
): MotionEffect => ({
  id,
  kind: 'entrance',
  duration,
  // one sprite frame after another (the easing shapes the frames' progress, `ps`)
  easing: 'steps(1,end)',
  params,
  keyframes: ({ duration: d }) => {
    const n = maskFrames(d)
    return Array.from({ length: n }, (_, k) => ({ o: k / (n - 1), mk: k / (n - 1) }))
  },
  runtime: (ctx) => {
    const n = maskFrames(ctx.duration)
    const long = Math.max(1, ctx.box.width, ctx.box.height)
    const k = Math.min(MASK_SIDE / long, 0.5)
    const w = Math.max(8, Math.round(ctx.box.width * k))
    const h = Math.max(8, Math.round(ctx.box.height * k))
    const curve = easing(ctx.easing ?? ease)
    const q: Record<string, ParamValue> = { ...ctx.params }
    // hatching lines are drawn at the mask's scale
    if (id === 'hatch-in') q.line = Math.max(1, Math.round(num(ctx.params.line, 3) * k * 10) / 10)
    return {
      mask: {
        p: id,
        s: ctx.seed,
        w,
        h,
        n,
        ps: Array.from({ length: n }, (_, i) => Math.round(curve(i / (n - 1)) * 1e4) / 1e4),
        q,
        from: sideOf(ctx.params.from),
      },
    }
  },
  reduced: 'fade',
  pptx,
  video: 'mask from materialMask (the same arrival map), thresholded per frame',
})

export const inkRoll = material(
  'ink-roll',
  1800,
  // a roller at an even pace: `reveal` looked done at a third of the run (9.26)
  'linear',
  { from: 'left', passes: 2 },
  wipeFrom('left'),
)
export const brushReveal = material(
  'brush-reveal',
  1200,
  'settle',
  { strokes: 3, edge: 'matte' },
  wipeFrom(),
)
export const hatchIn = material(
  'hatch-in',
  1400,
  'settle',
  { angle: 45, layers: 2, line: 3 },
  wipeFrom(),
)
export const scribbleIn = material('scribble-in', 1200, 'linear', { density: 1.2 }, wipeFrom())
// eased out, not `ink`, which covers three quarters in a fifth of the run (9.26)
export const inkBleed = material('ink-bleed', 1600, 'ease-out', {}, lossy('fade'))
