// SPDX-License-Identifier: Apache-2.0
// Radial stagger (docs/spec/motion.md, 9.13; apiary's comb, qubit's lattice): on a group,
// each child plays `of` (else apiary's cell pop) delayed by its distance from a seed point,
// 0.85 ms a px (qubit) plus a seeded jitter of up to 70 ms (apiary), the whole fitted to
// the run. On another element it is the pop itself.
import { radialStagger } from '../orders'
import type { MotionEffect } from '../registry'
import { effectOf } from './index'
import { lossy, num } from './kit'
import { centre, seedPoint } from './kit-gallery'

export const radialStaggerEffect: MotionEffect = {
  id: 'radial-stagger',
  kind: 'entrance',
  duration: 1400,
  easing: 'overshoot',
  params: { origin: 'centre', rate: 0.85, jitter: 70, of: '', dir: '' },
  // apiary's cell: its wall pops from 55 % past its size, its fade done at 75 %
  keyframes: ({ kids }) =>
    kids
      ? []
      : [
          { o: 0, opacity: 0, scale: 0.55 },
          { o: 0.75, opacity: 1 },
          { o: 1, scale: 1 },
        ],
  members: ({ kids = [], params, duration, seed }) => {
    const D = Math.max(1, duration)
    const of = String(params.of || '')
    const run = Math.min(of ? effectOf(of).duration : 640, D * 0.6, D)
    const origin = seedPoint(kids, params.origin)
    const boxes = kids.map((k) => ({ ...centre(k), width: 0, height: 0 }))
    const far = Math.max(0, ...boxes.map((b) => Math.hypot(b.x - origin.x, b.y - origin.y)))
    const near = Math.min(...boxes.map((b) => Math.hypot(b.x - origin.x, b.y - origin.y)))
    const jitter = Math.max(0, num(params.jitter, 70))
    const room = Math.max(0, D - run - jitter)
    const wanted =
      params.spread !== undefined ? num(params.spread, 0) : num(params.rate, 0.85) * (far - near)
    const spread = Math.min(Math.max(0, wanted), room)
    // the jitter on one side (0 to `jitter` ms), so nothing starts before the first
    const at = radialStagger(boxes, { origin, spread, seed })
    const jit = radialStagger(boxes, { origin, spread: 0, jitter: jitter / 2, seed })
    const dir = String(params.dir || '')
    return kids.map((_, index) => ({
      index,
      at: at[index]! + jit[index]!,
      duration: run,
      ...(of ? { effect: of } : {}),
      ...(of && dir ? { params: { from: dir } } : {}),
    }))
  },
  reduced: 'fade',
  pptx: lossy('zoom'),
  video: 'exact',
}
