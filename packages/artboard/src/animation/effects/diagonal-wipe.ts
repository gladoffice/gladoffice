// SPDX-License-Identifier: Apache-2.0
// Diagonal wipe (docs/spec/motion.md, 2.4 and 9.9): a straight edge slanted by `angle`
// sweeps across from `from`.
import type { MotionEffect } from '../registry'
import { num, sideOf, sweepPolygon, sweepSize, wipeFrom } from './kit'

export const diagonalWipe: MotionEffect = {
  id: 'diagonal-wipe',
  kind: 'entrance',
  duration: 1000,
  easing: 'reveal',
  params: { angle: 30, from: 'left' },
  keyframes: ({ box, params }) => {
    const from = sideOf(params.from)
    const { along, across } = sweepSize(box, from)
    const angle = Math.min(75, Math.max(0, num(params.angle, 30)))
    // half the edge's lean, in shares of the sweep
    const dx = (Math.tan((angle * Math.PI) / 180) * across) / 2 / along
    const lo = -2 * dx - 0.01
    const at = (x: number) =>
      sweepPolygon(
        [
          [lo, 0],
          [x + dx, 0],
          [x - dx, 1],
          [lo, 1],
        ],
        from,
      )
    return [
      { o: 0, polygon: at(-dx) },
      { o: 1, polygon: at(1 + dx + 0.01) },
    ]
  },
  reduced: 'fade',
  pptx: wipeFrom('left'),
  video: 'exact',
}
