// SPDX-License-Identifier: Apache-2.0
// Stitch (docs/spec/motion.md, 2.6 and 9.17): cross-stitch or embroidery being stitched.
// The element is a grid of cells (`cell` % of its width) stitched in serpentine rows; a
// band of cells runs ahead of the finished ones, each a `/` half (cross), every other cell
// (running: the out pass) or under a slanted front (satin), and the finished cells catch up
// (the `X`, the return pass). A stepped clip polygon with a fixed number of points.
import type { EffectContext, MotionEffect } from '../registry'
import { num, sideOf } from './kit'
import { heldFrames, r2 } from './kit-sig'

/** the grid: columns and rows of cells, and the half-stitched band's length in cells */
export function stitchGrid({ box, params }: Pick<EffectContext, 'box' | 'params'>) {
  const cols = Math.max(4, Math.min(80, Math.round(100 / Math.max(0.5, num(params.cell, 2.5)))))
  const cellPx = Math.max(1, box.width) / cols
  const rows = Math.max(1, Math.min(80, Math.round(Math.max(1, box.height) / cellPx)))
  const band = Math.max(2, Math.min(6, Math.round(cols / 5)))
  return { cols, rows, band }
}

/**
 * The stitched area at progress `q` (0–1) as a clip polygon in % of the box, before the
 * sides are applied: rows from the top, the first row from the left.
 */
export function stitchPolygon(
  q: number,
  kind: string,
  { cols, rows, band }: { cols: number; rows: number; band: number },
): number[] {
  // each row: the half band runs `cols` cells, then waits while the finished cells catch up
  const per = cols + band
  const f = Math.min(rows * per, Math.max(0, q) * rows * per)
  const row = Math.min(rows, Math.floor(f / per))
  const inRow = row < rows ? Math.floor(f - row * per) : 0
  const half = Math.min(cols, inRow)
  const done = Math.max(0, Math.min(cols, inRow - band))
  const w = 100 / cols
  const yT = (row / rows) * 100
  const yB = row < rows ? ((row + 1) / rows) * 100 : 100
  // built from the left; odd rows are mirrored (serpentine)
  const pts: number[] = [0, 0, 100, 0, 100, yT]
  const front = half * w
  const back = done * w
  // the band, from its front back to the finished cells: `band` cells of 4 points each
  for (let k = 0; k < band; k++) {
    const b = Math.max(back, front - k * w)
    const a = Math.max(back, front - (k + 1) * w)
    if (b <= a) {
      pts.push(back, yT, back, yT, back, yT, back, yT)
      continue
    }
    if (kind === 'running') {
      // every other cell along the row: a stitch, then a gap
      if (Math.round(a / w) % 2 === 0) pts.push(b, yT, b, yB, a, yB, a, yT)
      else pts.push(b, yT, b, yT, a, yT, a, yT)
    } else if (kind === 'satin') {
      // one slanted front across the band
      const at = (x: number) => yT + ((front - x) / Math.max(1e-6, front - back)) * (yB - yT)
      pts.push(b, at(b), a, at(a), a, at(a), a, at(a))
    } else pts.push(b, yT, a, yB, a, yB, a, yT)
  }
  pts.push(back, yB, 0, yB)
  const odd = row % 2 === 1 && row < rows
  return pts.map((v, i) => r2(odd && i % 2 === 0 ? 100 - v : v))
}

/** a polygon in the stitch's own frame (rows from the top, first from the left) turned to `from` */
function turned(pts: number[], from: string): number[] {
  if (from === 'right') return pts.map((v, i) => (i % 2 ? v : r2(100 - v)))
  if (from === 'bottom') return pts.map((v, i) => (i % 2 ? r2(100 - v) : v))
  return pts
}

export const stitch: MotionEffect = {
  id: 'stitch',
  kind: 'entrance',
  duration: 1800,
  // the stitching is steady: frames held at 15 a second
  easing: 'steps(1,end)',
  params: { kind: 'cross', cell: 2.5, from: 'left' },
  keyframes: (ctx) => {
    const grid = stitchGrid(ctx)
    const kind = String(ctx.params.kind)
    const from = sideOf(ctx.params.from)
    return heldFrames(ctx.duration, 15, (q) => ({
      polygon: turned(stitchPolygon(q, kind, grid), from),
    }))
  },
  reduced: 'fade',
  pptx: { effect: 'wipe', direction: 'top', lossy: true },
  video: 'exact',
}
