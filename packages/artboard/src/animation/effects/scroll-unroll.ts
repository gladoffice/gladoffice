// SPDX-License-Identifier: Apache-2.0
// Scroll unroll (docs/spec/motion.md, 2.7 and 9.17): a hand scroll unrolls (a hanging
// scroll: downwards). An inset clip opens from `from` while a rod (an overlay beside the
// element, a shaded bar a little longer than the paper) rides the opening edge and fades
// at the end.
import { isPlainColor } from '../../text/runs'
import type { EffectContext, MotionEffect } from '../registry'
import { type Side, sideOf } from './kit'
import { cssOf } from './kit-sig'
import { HIDDEN_FROM } from './wipe'

/** the side it unrolls from: a hand scroll from `from` (left or right), a hanging one from the top (or `from` bottom) */
const sideFrom = ({ params }: Pick<EffectContext, 'params'>): Side => {
  const from = sideOf(params.from)
  if (params.axis === 'y') return from === 'bottom' ? 'bottom' : 'top'
  return from === 'right' ? 'right' : 'left'
}

export const scrollUnroll: MotionEffect = {
  id: 'scroll-unroll',
  kind: 'entrance',
  duration: 1600,
  easing: 'glide',
  params: { axis: 'x', from: 'left', rod: '#6b4423' },
  keyframes: (ctx) => [
    { o: 0, inset: HIDDEN_FROM[sideFrom(ctx)]! },
    { o: 1, inset: [0, 0, 0, 0] },
  ],
  runtime: (ctx) => {
    const { box, params } = ctx
    const side = sideFrom(ctx)
    const across = side === 'left' || side === 'right'
    const length = across ? box.width : box.height
    const span = across ? box.height : box.width
    const t = Math.max(8, Math.round(0.035 * length))
    const over = Math.round(0.04 * span)
    const rod = isPlainColor(params.rod) ? String(params.rod) : '#6b4423'
    const shade = `linear-gradient(${across ? 90 : 180}deg,rgba(0,0,0,.45),rgba(255,255,255,.25) 40%,rgba(0,0,0,.5))`
    // the rod starts on the edge it unrolls from and ends past the far one
    const x0 = side === 'right' ? box.x + box.width - t / 2 : across ? box.x - t / 2 : box.x - over
    const y0 =
      side === 'bottom' ? box.y + box.height - t / 2 : across ? box.y - over : box.y - t / 2
    const w = across ? t : span + 2 * over
    const h = across ? span + 2 * over : t
    const dist = Math.round(length * (side === 'right' || side === 'bottom' ? -1 : 1))
    const move = (k: number) => (across ? `translateX(${k}px)` : `translateY(${k}px)`)
    return {
      ov: [
        {
          st:
            `left:${Math.round(x0)}px;top:${Math.round(y0)}px;width:${w}px;height:${h}px;` +
            `background:${shade},${rod};border-radius:${Math.round(t / 2)}px;box-shadow:0 0 6px rgba(0,0,0,.35)`,
          out: true,
          kf: [
            { offset: 0, transform: move(0), opacity: 1, easing: cssOf('glide') },
            { offset: 0.92, transform: move(Math.round(dist * 0.985)), opacity: 1 },
            { offset: 1, transform: move(dist), opacity: 0 },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'left', lossy: true },
  video: 'the rod is an overlay: drawn from the player frame by frame',
}
