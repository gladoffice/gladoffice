// SPDX-License-Identifier: Apache-2.0
// The signature reveals that need a mask (docs/spec/motion.md, 9.17): tile-flip,
// halftone-develop, dab-in and spray-in. Their arrival maps are the optional module
// ../material-sig.ts; the element's own animation steps through a sprite of its frames, as
// the material reveals do (./material.ts), and over the page's mask budget a wipe plays.
import { easing } from '../easing'
import type { EffectContext, MotionEffect, ParamValue, PptxMapping } from '../registry'
import { lossy, num, sideOf, wipeFrom } from './kit'
import { MASK_SIDE, maskFrames } from './material'
import { pageUnit } from './units'

/** the mask's size and the parameters its pattern reads */
type Sizing = (ctx: EffectContext) => { w: number; h: number; q?: Record<string, ParamValue> }

/** half the element's size or less, at most `side` px on its long side */
const scaled =
  (side: number): Sizing =>
  ({ box }) => {
    const long = Math.max(1, box.width, box.height)
    const k = Math.min(side / long, 0.5)
    return {
      w: Math.max(8, Math.round(box.width * k)),
      h: Math.max(8, Math.round(box.height * k)),
    }
  }

/**
 * The dabs' mask grows with the element (docs/spec/motion.md, 9.22): its long side a third
 * of the element's, from 240 to 640 px, so a dab's edge shows no steps on a full-width
 * picture and a sprite of 24 frames stays under 16,384 px
 */
const dabSize: Sizing = (ctx) => {
  const long = Math.max(1, ctx.box.width, ctx.box.height)
  return scaled(Math.min(640, Math.max(240, long / 3)))(ctx)
}

/**
 * The halftone's mask: at least 4 px a cell (a cell grows on large elements) and at most
 * 480 px on the long side, so the dots stay round
 */
const HALFTONE_SIDE = 480
const halftoneSize: Sizing = ({ box, page, params }) => {
  const long = Math.max(1, box.width, box.height)
  const cell = Math.max(num(params.cell, 10) * pageUnit(page), (4 * long) / HALFTONE_SIDE, 2)
  const k = Math.min(1, 5 / cell, HALFTONE_SIDE / long)
  return {
    w: Math.max(8, Math.round(box.width * k)),
    h: Math.max(8, Math.round(box.height * k)),
    q: { cell: Math.round(cell * k * 100) / 100 },
  }
}

const signature = (
  id: string,
  duration: number,
  ease: string,
  params: Record<string, ParamValue>,
  size: Sizing,
  pptx: PptxMapping,
): MotionEffect => ({
  id,
  kind: 'entrance',
  duration,
  easing: 'steps(1,end)',
  params,
  keyframes: ({ duration: d }) => {
    const n = maskFrames(d)
    return Array.from({ length: n }, (_, k) => ({ o: k / (n - 1), mk: k / (n - 1) }))
  },
  runtime: (ctx) => {
    const n = maskFrames(ctx.duration)
    const { w, h, q } = size(ctx)
    const curve = easing(ctx.easing ?? ease)
    return {
      mask: {
        p: id,
        s: ctx.seed,
        w,
        h,
        n,
        ps: Array.from({ length: n }, (_, i) => Math.round(curve(i / (n - 1)) * 1e4) / 1e4),
        q: { ...ctx.params, ...q },
        from: sideOf(ctx.params.from, id === 'spray-in' ? 'left' : 'top'),
      },
    }
  },
  reduced: 'fade',
  pptx,
  video: 'mask from signatureMask (the same arrival map), thresholded per frame',
})

export const tileFlip = signature(
  'tile-flip',
  1400,
  'linear',
  { tiles: 8, order: 'diagonal' },
  scaled(MASK_SIDE),
  // PowerPoint's Checkerboard is not written yet (9.4)
  lossy('fade'),
)
export const halftoneDevelop = signature(
  'halftone-develop',
  1400,
  // linear, so the dots read as they develop (9.26)
  'linear',
  { cell: 10, angle: 45 },
  halftoneSize,
  lossy('fade'),
)
export const dabIn = signature(
  'dab-in',
  1400,
  'linear',
  { shape: 'dab', size: 2.5 },
  dabSize,
  // PowerPoint's Dissolve In is not written yet (9.4)
  lossy('fade'),
)
export const sprayIn = signature(
  'spray-in',
  1000,
  'linear',
  { stencil: false, from: 'left' },
  scaled(200),
  wipeFrom('left'),
)
/** contour-rise on a picture (./contour-rise.ts) */
export const contourMask = signature('contour-rise', 1200, 'linear', {}, scaled(200), lossy('fade'))
