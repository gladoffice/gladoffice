// SPDX-License-Identifier: Apache-2.0
// Iris (docs/spec/motion.md, 2.4 and 9.9): a circle opens from a point of the picture (its
// centre by default) until it reaches the farthest corner. `shape` opens a rectangle, a
// diamond or a cross from the centre instead (PowerPoint's Box, Diamond and Plus).
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** a diamond or a cross at an opening `k` (0–1), x and y pairs in % of the box */
function shapePolygon(shape: string, k: number): number[] {
  const r = (v: number) => Math.round(v * 100) / 100
  if (shape === 'diamond') {
    // its corners pass the box's corners at k = 1
    const d = 100 * k
    return [50, r(50 - d), r(50 + d), 50, 50, r(50 + d), r(50 - d), 50]
  }
  // a cross whose arms pass the edges and whose middle fills the box at k = 1; both grow
  // evenly, as the frames between the two keyframes are interpolated
  const arm = r(100 * k)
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
      return [
        { o: 0, polygon: shapePolygon(shape, 0) },
        { o: 1, polygon: shapePolygon(shape, 1) },
      ]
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
  // a circle, rectangle, diamond or cross is written as PowerPoint's Circle, Box, Diamond
  // or Plus by the pptx export (docs/spec/pptx-mapping.md, Animation presets); elsewhere a zoom
  pptx: lossy('zoom'),
  video: 'exact',
}
