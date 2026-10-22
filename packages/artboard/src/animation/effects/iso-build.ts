// SPDX-License-Identifier: Apache-2.0
// Iso build (docs/spec/motion.md, 2.7 and 9.17): isometric blocks rise from the ground
// plane back to front and settle with a small bounce. On a group, its children in depth
// order (the highest bottom edge first, then left to right), `stagger` apart, fitted to the
// run; a lone element rises the same way.
import type { Kid, MotionEffect } from '../registry'
import { num } from './kit'
import { pageUnit } from './units'

/** a group's children back to front: farther up the picture is farther back */
export const isoOrder = (kids: readonly Kid[]) =>
  kids
    .map((k, i) => ({ i, bottom: k.y + k.height, x: k.x }))
    .sort((a, b) => a.bottom - b.bottom || a.x - b.x || a.i - b.i)
    .map((k) => k.i)

export const isoBuild: MotionEffect = {
  id: 'iso-build',
  kind: 'entrance',
  duration: 1000,
  easing: 'overshoot',
  params: { rise: 40, stagger: 90 },
  keyframes: ({ kids, params, page }) =>
    kids
      ? []
      : [
          { o: 0, opacity: 0, y: Math.round(num(params.rise, 40) * pageUnit(page)) },
          { o: 0.35, opacity: 1 },
          { o: 1, y: 0 },
        ],
  members: ({ kids = [], params, duration }) => {
    const D = Math.max(1, duration)
    const run = Math.min(560, D * 0.6)
    const order = isoOrder(kids)
    const n = order.length
    const stagger = n > 1 ? Math.min(num(params.stagger, 90), (D - run) / (n - 1)) : 0
    const at = new Map(order.map((index, k) => [index, Math.round(k * stagger)]))
    return kids.map((_, index) => ({ index, at: at.get(index)!, duration: Math.round(run) }))
  },
  reduced: 'fade',
  pptx: { effect: 'flyIn', direction: 'bottom', lossy: true },
  video: 'exact',
}
