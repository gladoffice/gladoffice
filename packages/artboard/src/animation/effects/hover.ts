// SPDX-License-Identifier: Apache-2.0
// The hover vocabulary (docs/spec/motion.md, 6.2): each plays forwards while the pointer or
// keyboard focus is on its element and back when it leaves (hooks.ts); 0 is at rest.
import type { MotionKeyframe } from '../frame'
import type { MotionEffect } from '../registry'
import { num } from './kit'
import { pageUnit, r3 } from './units'

const hover = (id: string, rest: Partial<MotionEffect>): MotionEffect => ({
  id,
  kind: 'hover',
  duration: 160,
  easing: 'settle',
  reduced: 'none',
  pptx: null,
  video: 'the element at rest (a video has no pointer)',
  ...rest,
})

/** the most a hover may lift a card, page px (docs/spec/motion.md, 9.31) */
const LIFT_MAX = 6

/**
 * a card rises `distance` page px (scaled by the page unit, at most 6 px), its shadow
 * deepening; `distance` 0 is the shadow alone, a hover that does not move (9.31)
 */
export const hoverLift = hover('hover-lift', {
  params: { distance: LIFT_MAX },
  keyframes: (ctx) => {
    const d = Math.max(0, Math.min(LIFT_MAX, num(ctx.params.distance, LIFT_MAX)))
    return [
      { o: 0, y: 0, lift: 0 },
      {
        o: 1,
        y: r3(-Math.min(LIFT_MAX, d * pageUnit(ctx.page))),
        lift: r3(10 * pageUnit(ctx.page)),
      },
    ]
  },
})

/** the inside of the frame needed to keep a scale of `s` within the frame, each side in % */
const keep = (s: number) => r3(50 * (1 - 1 / s))

/** a picture scales 1.05 inside its own frame, which clips it (its box never moves); any
 * other element scales clipped to its own box */
export const hoverZoom = hover('hover-zoom', {
  keyframes: (ctx) =>
    ctx.type === 'image'
      ? []
      : [
          { o: 0, scale: 1, inset: [0, 0, 0, 0] },
          { o: 1, scale: 1.05, inset: [keep(1.05), keep(1.05), keep(1.05), keep(1.05)] },
        ],
  parts: (ctx): Record<string, MotionKeyframe[]> =>
    ctx.type === 'image'
      ? {
          picture: [
            { o: 0, scale: 1 },
            { o: 1, scale: 1.05 },
          ],
        }
      : {},
})

/** a fill comes in from the side the pointer entered by (hooks.ts turns it) */
export const hoverFill = hover('hover-fill', {
  // a dark tint; templates set their accent
  params: { color: 'rgba(0,0,0,0.16)' },
  parts: () => ({
    'hover-fill': [
      { o: 0, inset: [0, 100, 0, 0] },
      { o: 1, inset: [0, 0, 0, 0] },
    ],
  }),
})

/** the runs' underline draws from the left (and leaves to the right, hooks.ts) */
export const hoverUnderline = hover('hover-underline', {
  params: { style: 'straight', width: 0.06 },
  parts: () => ({
    mark: [
      { o: 0, mark: 0 },
      { o: 1, mark: 1 },
    ],
  }),
})
