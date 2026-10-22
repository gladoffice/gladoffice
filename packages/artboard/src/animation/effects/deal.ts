// SPDX-License-Identifier: Apache-2.0
// Deal (docs/spec/motion.md, 9.13; legerdemain's deck): on a group, every child waits
// squared on one stack (its centre on the seed point, its own turn undone but for a seeded
// jitter) and is dealt to its place in turn, `stagger` ms apart, on legerdemain's deal curve.
// A lone element is dealt from below the page's centre.
import type { MotionKeyframe } from '../frame'
import { mulberry32 } from '../random'
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'
import { centre, inTurn, r3, seedPoint } from './kit-gallery'

export const deal: MotionEffect = {
  id: 'deal',
  kind: 'entrance',
  duration: 1200,
  easing: 'cubic-bezier(.34,.04,.14,1)',
  params: { origin: 'centre', stagger: 40, turn: 1.4 },
  keyframes: ({ kids, params, box, page, seed }): MotionKeyframe[] => {
    if (kids) return []
    // a child of a dealt group: from the stack (its move), waiting until its turn
    const member = params.dx !== undefined
    const dx = member ? num(params.dx, 0) : page.width / 2 - (box.x + box.width / 2)
    const dy = member ? num(params.dy, 0) : page.height * 1.15 - (box.y + box.height / 2)
    const turn = member ? num(params.rot, 0) : (mulberry32(seed)() * 2 - 1) * num(params.turn, 1.4)
    const at = Math.min(0.95, Math.max(0, num(params.at, 0)))
    const end = Math.min(1, Math.max(at + 0.01, at + num(params.run, 1)))
    const from = { x: r3(dx), y: r3(dy), rotate: r3(turn) }
    return [
      { o: 0, ...from },
      ...(at > 0 ? [{ o: r3(at), ...from }] : []),
      { o: r3(end), x: 0, y: 0, rotate: 0 },
    ]
  },
  members: ({ kids = [], params, duration, seed }) => {
    const D = Math.max(1, duration)
    const stack = seedPoint(kids, params.origin)
    const rand = mulberry32(seed)
    const { run, st } = inTurn(kids.length, D, num(params.stagger, 40))
    const jitter = num(params.turn, 1.4)
    return kids.map((k, index) => {
      const c = centre(k)
      return {
        index,
        at: 0,
        duration: D,
        params: {
          dx: r3(stack.x - c.x),
          dy: r3(stack.y - c.y),
          rot: r3(-k.rotation + (rand() * 2 - 1) * jitter),
          at: r3((index * st) / D),
          run: r3(run / D),
        },
      }
    })
  },
  reduced: 'fade',
  pptx: lossy('flyIn', 'bottom'),
  video: 'exact',
}
