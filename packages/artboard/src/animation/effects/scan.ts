// SPDX-License-Identifier: Apache-2.0
// Scan (docs/spec/motion.md, 9.38): a scanner's bright bar crosses the element from `from`
// and uncovers it as it goes.
import type { MotionEffect } from '../registry'
import { num, sideOf, wipeFrom } from './kit'
import { colorsOf } from './kit-b2'
import { pageUnit, r3 } from './units'
import { HIDDEN_FROM } from './wipe'

export const scan: MotionEffect = {
  id: 'scan',
  kind: 'entrance',
  duration: 1200,
  easing: 'linear',
  params: { from: 'top', color: '#8fe9ff' },
  keyframes: (ctx) => [
    { o: 0, inset: HIDDEN_FROM[sideOf(ctx.params.from, 'top')]! },
    { o: r3(bar(ctx).at), inset: [0, 0, 0, 0] },
    { o: 1, inset: [0, 0, 0, 0] },
  ],
  runtime: (ctx) => {
    const { side, length, size, at } = bar(ctx)
    const vertical = side === 'top' || side === 'bottom'
    const forward = side === 'top' || side === 'left'
    const to = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[side]
    const [color] = colorsOf(ctx.params.color, ['#8fe9ff'])
    // the bar's bright edge stays on the edge of the clip, then leaves the box
    const place = (p: number) => {
      const front = p * (length + size)
      const v = `${r3(forward ? front - size : length - front)}px`
      return vertical ? `0 ${v}` : `${v} 0`
    }
    const easing = ctx.ease ?? 'linear'
    return {
      ov: [
        {
          st:
            `inset:0;background-repeat:no-repeat;background-size:${vertical ? `100% ${size}px` : `${size}px 100%`};` +
            `background-image:linear-gradient(to ${to},transparent,${color} 92%,#fff)`,
          kf: [
            { offset: 0, backgroundPosition: place(0), easing },
            { offset: r3(at), backgroundPosition: place(at), easing },
            { offset: 1, backgroundPosition: place(1) },
          ],
        },
      ],
    }
  },
  reduced: 'fade',
  pptx: wipeFrom('top'),
  video: 'exact',
}

/** the bar: its side, the way it goes, its own depth (px) and when its edge reaches the end */
function bar({ box, page, params }: Parameters<NonNullable<MotionEffect['runtime']>>[0]) {
  const side = sideOf(params.from, 'top')
  const length = Math.max(1, side === 'top' || side === 'bottom' ? box.height : box.width)
  const size = r3(Math.min(length / 4, num(60 * pageUnit(page), 60)))
  return { side, length, size, at: length / (length + size) }
}
