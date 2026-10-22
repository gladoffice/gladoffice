// SPDX-License-Identifier: Apache-2.0
// Backlight (docs/spec/motion.md, 2.7 and 9.17): shadow puppets. A screen behind the scene
// lights up warm; silhouettes slide in with a damped swing from their top edge. A lone
// element is the screen (`part: figure` makes it a silhouette); on a group, its largest
// child is the screen and lights first (the first 800 ms), the others are silhouettes
// that slide in from the nearer side after it.
import type { EffectContext, MotionEffect } from '../registry'
import { lossy } from './kit'
import { pageUnit } from './units'

/** the screen's light: from dark and warm to past its own and back */
const SCREEN = [
  { o: 0, opacity: 0, bright: 0.1, sepia: 0.6 },
  { o: 0.15, opacity: 1 },
  { o: 0.55, bright: 1.15, sepia: 0.25 },
  { o: 1, bright: 1, sepia: 0 },
]

/** a silhouette sliding in from `from` with a damped swing about its top edge */
function figure({ params, box, page }: EffectContext) {
  const left =
    params.from === 'left' || (params.from !== 'right' && box.x + box.width / 2 <= page.width / 2)
  const d = Math.round(0.12 * page.width) || Math.round(160 * pageUnit(page))
  const s = left ? -1 : 1
  return [
    { o: 0, opacity: 0, x: s * d, rotate: s * -7 },
    { o: 0.25, opacity: 1 },
    { o: 0.55, x: 0, rotate: s * 5 },
    { o: 0.75, rotate: s * -2.5 },
    { o: 0.9, rotate: s * 1 },
    { o: 1, x: 0, rotate: 0 },
  ]
}

export const backlight: MotionEffect = {
  id: 'backlight',
  kind: 'entrance',
  duration: 1500,
  easing: 'settle',
  params: { part: 'auto', from: '' },
  keyframes: (ctx) => {
    if (ctx.kids) return []
    return ctx.params.part === 'figure' ? figure(ctx) : SCREEN
  },
  runtime: ({ params, kids }) => (!kids && params.part === 'figure' ? { origin: '50% 0%' } : {}),
  members: ({ kids = [], duration }) => {
    const D = Math.max(1, duration)
    let screen = 0
    kids.forEach((k, i) => {
      if (k.width * k.height > kids[screen]!.width * kids[screen]!.height) screen = i
    })
    const light = Math.min(800, D * 0.55)
    const others = kids.length - 1
    const slide = Math.min(700, D - light)
    const room = Math.max(0, D - light - slide)
    return kids.map((_, index) => {
      if (index === screen)
        return { index, at: 0, duration: Math.round(light), params: { part: 'screen' } }
      const k = index - (index > screen ? 1 : 0)
      return {
        index,
        at: Math.round(light * 0.7 + (others > 1 ? (room * k) / (others - 1) : 0)),
        duration: Math.round(slide),
        params: { part: 'figure' },
      }
    })
  },
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'exact',
}
