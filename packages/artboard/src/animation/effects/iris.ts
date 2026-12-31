// SPDX-License-Identifier: Apache-2.0
// Iris (docs/spec/motion.md, 2.4 and 9.9): a circle opens from a point of the picture (its
// centre by default) until it reaches the farthest corner. `shape` opens a rectangle, a
// diamond or a cross from the centre instead (PowerPoint's Box, Diamond and Plus).
import type { MotionEffect } from '../registry'
import { num } from './kit'

/** a diamond or a cross at an opening `k` (0–1), x and y pairs in % of the box */
export function shapePolygon(shape: string, k: number): number[] {
  const r = (v: number) => Math.round(v * 100) / 100
  if (shape === 'diamond') {
    // its corners pass the box's corners at k = 1
    const d = 100 * k
    return [50, r(50 - d), r(50 + d), 50, 50, r(50 + d), r(50 - d), 50]
  }
  // a cross whose arms reach the edges first and whose middle fills the box at k = 1
  const arm = r(50 * Math.min(1, k * 2))
  const w = r(50 * k)
  const [a0, a1, w0, w1] = [50 - arm, 50 + arm, 50 - w, 50 + w]
  const corners: [number, number][] = [
    [w0, a0],
    [w1, a0],
    [w1, w0],
    [a1, w0],
    [a1, w1],
    [w1, w1],
    [w1, a1],
    [w0, a1],
    [w0, w1],
    [a0, w1],
    [a0, w0],
    [w0, w0],
  ]
  return corners.flat()
}

export const iris: MotionEffect = {
  id: 'iris',
  kind: 'entrance',
  duration: 1000,
  easing: 'reveal',
  params: { x: 50, y: 50, shape: 'circle' },
  keyframes: ({ box, params }) => {
    const shape = String(params.shape ?? 'circle')
    if (shape === 'rectangle') {
      return [
        { o: 0, inset: [50, 50, 50, 50] },
        { o: 1, inset: [0, 0, 0, 0] },
      ]
    }
    if (shape === 'diamond' || shape === 'cross') {
      // half way the cross's arms reach the edges, and only its middle grows on
      const steps = shape === 'cross' ? [0, 0.5, 1] : [0, 1]
      return steps.map((o) => ({ o, polygon: shapePolygon(shape, o) }))
    }
    const cx = num(params.x, 50)
    const cy = num(params.y, 50)
    const w = Math.max(1, box.width)
    const h = Math.max(1, box.height)
    // circle() percentages refer to the box's diagonal / √2
    const ref = Math.hypot(w, h) / Math.SQRT2
    const far = Math.max(
      ...[
        [0, 0],
        [w, 0],
        [0, h],
        [w, h],
      ].map(([x, y]) => Math.hypot(x! - (cx / 100) * w, y! - (cy / 100) * h)),
    )
    const r = Math.ceil((far / ref) * 1000) / 10 + 1
    return [
      { o: 0, circle: [0, cx, cy] },
      { o: 1, circle: [r, cx, cy] },
    ]
  },
  reduced: 'fade',
  pptx: { effect: 'shapeIn' },
  video: 'exact',
}
