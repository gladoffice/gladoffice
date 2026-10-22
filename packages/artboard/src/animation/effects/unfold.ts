// SPDX-License-Identifier: Apache-2.0
// Cut unfold and fold unfold (docs/spec/motion.md, 2.7 and 9.17): folded paper opening.
// The element shows its first panel only; each other panel is a ghost copy of the element
// clipped to that panel, lying folded over the one before (turned 170–180° about their
// crease) and swinging open in perspective, shaded while it turns. A copy turns about its
// own centre, so it moves by what keeps the crease in place.
import { easing } from '../easing'
import type { MotionKeyframe } from '../frame'
import type { EffectContext, MotionEffect, Piece } from '../registry'
import { lossy, num } from './kit'
import { r2 } from './kit-sig'

/** a panel's clip polygon in % of the box: [a, b] along the axis that is cut */
const panel = (a: number, b: number, vertical: boolean) =>
  (vertical ? [a, 0, b, 0, b, 100, a, 100] : [0, a, 100, a, 100, b, 0, b]).map(r2)

/**
 * A panel unfolding about its crease at `crease` (% along the axis), from `from` degrees
 * to flat, between `start` and `end` of the run, as a ghost's keyframes.
 */
function unfolding(
  ctx: EffectContext,
  clip: number[],
  crease: number,
  vertical: boolean,
  from: number,
  start: number,
  end: number,
  appear = start,
): Piece {
  const { box } = ctx
  const pz = Math.round(4 * Math.max(box.width, box.height, 1))
  const ease = easing('settle')
  const size = vertical ? box.width : box.height
  const frame = (o: number, deg: number, opacity: number): MotionKeyframe => {
    const t = (deg * Math.PI) / 180
    const shift = r2(((crease - 50) / 100) * size * (1 - Math.cos(t)))
    return {
      o: Math.round(o * 1e4) / 1e4,
      opacity,
      ...(vertical ? { ry: r2(deg), x: shift } : { rx: r2(-deg), y: shift }),
      pz,
      polygon: clip,
      bright: r2(0.75 + 0.25 * (1 - Math.min(1, Math.abs(deg) / 170))),
    }
  }
  const kf: MotionKeyframe[] = []
  // unseen until its turn; or fading in folded by `appear`, before it opens
  if (start > 0)
    kf.push(
      frame(0, from, 0),
      appear < start ? frame(appear, from, 1) : frame(Math.max(0, start - 0.001), from, 0),
    )
  const n = 12
  for (let i = 0; i <= n; i++) {
    const o = start + ((end - start) * i) / n
    kf.push(frame(o, from * (1 - ease(i / n)), 1))
  }
  if (end < 1) kf.push(frame(1, 0, 1))
  return { look: 'ghost', x: 0, y: 0, w: box.width, h: box.height, kf }
}

const vertical = (v: unknown) => !(v === 'horizontal' || v === 'x')

export const cutUnfold: MotionEffect = {
  id: 'cut-unfold',
  kind: 'entrance',
  duration: 1000,
  easing: 'linear',
  params: { axis: 'vertical' },
  keyframes: ({ params }) => {
    const v = vertical(params.axis)
    return [
      { o: 0, opacity: 0, polygon: panel(0, 50, v) },
      { o: 0.2, opacity: 1 },
      { o: 0.999, polygon: panel(0, 50, v) },
      { o: 1, polygon: panel(0, 100, v) },
    ]
  },
  pieces: (ctx) => {
    const v = vertical(ctx.params.axis)
    // the mirror half lies folded over the first and fades in with it, then swings open
    return [unfolding(ctx, panel(50, 100, v), 50, v, 180, 0.3, 1, 0.2)]
  },
  reduced: 'fade',
  // PowerPoint's Split opens from the middle
  pptx: lossy('splitIn'),
  video: 'exact; the folded half is a ghost clipped to it, turned flat',
}

export const foldUnfold: MotionEffect = {
  id: 'fold-unfold',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  params: { panels: 3, axis: 'y' },
  keyframes: ({ params }) => {
    const n = Math.max(2, Math.min(4, Math.round(num(params.panels, 3))))
    const v = vertical(params.axis)
    return [
      { o: 0, opacity: 0, polygon: panel(0, 100 / n, v) },
      { o: 0.12, opacity: 1 },
      { o: 0.999, polygon: panel(0, 100 / n, v) },
      { o: 1, polygon: panel(0, 100, v) },
    ]
  },
  pieces: (ctx) => {
    const n = Math.max(2, Math.min(4, Math.round(num(ctx.params.panels, 3))))
    const v = vertical(ctx.params.axis)
    const m = n - 1
    // each panel's window, the next starting when it is two thirds open
    const span = 0.85
    const win = span / (1 + (m - 1) * (2 / 3))
    return Array.from({ length: m }, (_, i) => {
      const k = i + 1
      const start = 0.15 + i * win * (2 / 3)
      return unfolding(
        ctx,
        panel((100 * k) / n, (100 * (k + 1)) / n, v),
        (100 * k) / n,
        v,
        170,
        start,
        Math.min(1, start + win),
      )
    })
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact; each panel is a ghost clipped to it, turned flat',
}
