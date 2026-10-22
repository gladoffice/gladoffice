// SPDX-License-Identifier: Apache-2.0
// Weave (docs/spec/motion.md, 2.6 and 9.17): the picture is woven in. Every other warp
// column hangs down from the top edge over the first 35 % of the run; then the weft rows
// pass one after another, each crossing the warp cell by cell from alternate sides (the
// first from `from`), filling the gaps. A stepped clip polygon: the lower edge of what is
// woven, column by column.
import { easing } from '../easing'
import type { MotionEffect } from '../registry'
import { num, sideOf } from './kit'
import { heldFrames, r2 } from './kit-sig'

/** the share of the run the warp takes */
export const WARP = 0.35

/**
 * The woven area at progress `q` as a clip polygon in % of the box, from the top edge,
 * the first weft from the left (`rtl`: from the right).
 */
export function weavePolygon(q: number, warp: number, weft: number, rtl = false): number[] {
  const hang = easing('settle')(Math.min(1, q / WARP)) * 100
  const w = Math.max(0, (q - WARP) / (1 - WARP)) * weft
  const row = Math.min(weft, Math.floor(w))
  // the shuttle's place in the current row, in whole columns
  const across = row < weft ? Math.floor((w - row) * (warp + 1)) : 0
  const pts: number[] = [0, 0]
  for (let c = 0; c < warp; c++) {
    // the shuttle starts on the left in even rows (on the right for rtl), alternating
    const fromLeft = (row % 2 === 0) !== rtl
    const index = fromLeft ? c : warp - 1 - c
    const weftDepth = ((row + (row < weft && index < across ? 1 : 0)) / weft) * 100
    const depth = Math.max(c % 2 === 1 ? hang : 0, Math.min(100, weftDepth))
    pts.push((c / warp) * 100, depth, ((c + 1) / warp) * 100, depth)
  }
  pts.push(100, 0)
  return pts.map(r2)
}

export const weave: MotionEffect = {
  id: 'weave',
  kind: 'entrance',
  duration: 1600,
  easing: 'steps(1,end)',
  params: { warp: 24, weft: 24, from: 'left' },
  keyframes: ({ params, duration }) => {
    const warp = Math.max(2, Math.min(64, Math.round(num(params.warp, 24))))
    const weft = Math.max(2, Math.min(64, Math.round(num(params.weft, 24))))
    const from = sideOf(params.from)
    const flip = from === 'bottom'
    return heldFrames(duration, 15, (q) => ({
      polygon: weavePolygon(q, warp, weft, from === 'right').map((v, i) =>
        flip && i % 2 ? r2(100 - v) : v,
      ),
    }))
  },
  reduced: 'fade',
  // PowerPoint's Checkerboard is not written yet (9.4)
  pptx: { effect: 'wipe', direction: 'top', lossy: true },
  video: 'exact',
}
