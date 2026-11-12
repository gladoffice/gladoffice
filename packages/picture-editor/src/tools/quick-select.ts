// SPDX-License-Identifier: Apache-2.0
// Quick selection (docs/spec/picture-editor.md, More selection tools), loaded when first
// chosen: painting with a round brush (Size) selects the painted pixels and grows from them
// over neighbouring pixels whose colour is near the mean colour under the brush so far; the
// threshold follows the spread of those colours, so the growth stops where the colour steps
// away (an edge). It samples the active layer, or the visible picture with Sample all layers.
// Shift adds to the selection, Alt subtracts, a plain stroke replaces it.
import type { Pixels } from '../pixels'
import type { SelectMode } from '../selection'
import type { ToolFactory, ToolHandler, ToolPointer } from './context'
import { QuickSelectOptions } from './select2/options.svelte'
import Options from './select2/QuickSelectOptions.svelte'

export interface QuickSelectHandler extends ToolHandler {
  state: QuickSelectOptions
}

/** the threshold's floor and ceiling (RGBA distance; the largest is 510) */
const MIN_THRESHOLD = 24
const MAX_THRESHOLD = 160
/** how many standard deviations of the brushed colours still count as similar */
const SPREAD = 2.5

export const quickSelect: ToolFactory = (ctx) => {
  const state = new QuickSelectOptions()
  let run: {
    mode: SelectMode
    src: Pixels
    /** 255 where the stroke selected */
    grown: Uint8Array
    /** 1 where the brush painted (its colours count in the statistics) */
    painted: Uint8Array
    /** sums of the painted colours and of their squares, per channel, and their number */
    sum: Float64Array
    squares: Float64Array
    n: number
    last: { x: number; y: number }
    applied: boolean
    before: Uint8Array | null
  } | null = null

  /** paints a dab at (cx, cy): its pixels join, their colours join the statistics, the selection grows from them */
  function dab(cx: number, cy: number) {
    const r = run!
    const { width, height, data } = r.src
    const radius = Math.max(0.5, ctx.brush.size / 2)
    const seeds: number[] = []
    const x0 = Math.max(0, Math.floor(cx - radius))
    const x1 = Math.min(width - 1, Math.floor(cx + radius))
    const y0 = Math.max(0, Math.floor(cy - radius))
    const y1 = Math.min(height - 1, Math.floor(cy + radius))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        // the pixel's centre within the brush; a brush smaller than a pixel takes the one under it
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > radius * radius && !(x === Math.floor(cx) && y === Math.floor(cy)))
          continue
        const q = y * width + x
        if (r.painted[q]) continue
        r.painted[q] = 1
        for (let c = 0; c < 4; c++) {
          const v = data[q * 4 + c]!
          r.sum[c] += v
          r.squares[c] += v * v
        }
        r.n++
        seeds.push(q)
      }
    if (!seeds.length) return
    const mean = [0, 1, 2, 3].map((c) => r.sum[c]! / r.n)
    let variance = 0
    for (let c = 0; c < 4; c++) variance += Math.max(0, r.squares[c]! / r.n - mean[c]! ** 2)
    const limit = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, SPREAD * Math.sqrt(variance))) ** 2
    const near = (q: number) => {
      const i = q * 4
      const dr = data[i]! - mean[0]!
      const dg = data[i + 1]! - mean[1]!
      const db = data[i + 2]! - mean[2]!
      const da = data[i + 3]! - mean[3]!
      return dr * dr + dg * dg + db * db + da * da <= limit
    }
    const grown = r.grown
    const stack: number[] = []
    for (const q of seeds)
      if (!grown[q]) {
        grown[q] = 255
        stack.push(q)
      }
    const visit = (q: number) => {
      if (grown[q] || !near(q)) return
      grown[q] = 255
      stack.push(q)
    }
    while (stack.length) {
      const q = stack.pop()!
      const qx = q % width
      if (qx > 0) visit(q - 1)
      if (qx < width - 1) visit(q + 1)
      if (q >= width) visit(q - width)
      if (q < width * (height - 1)) visit(q + width)
    }
  }

  /** dabs from the last point to `p`, a quarter of the brush apart, then shows the selection */
  function paint(p: ToolPointer) {
    const r = run!
    for (const point of p.points.length ? p.points : [p]) {
      const dx = point.x - r.last.x
      const dy = point.y - r.last.y
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, ctx.brush.size / 4)))
      for (let s = 1; s <= steps; s++) dab(r.last.x + (dx * s) / steps, r.last.y + (dy * s) / steps)
      r.last = { x: point.x, y: point.y }
    }
    show()
  }

  /** the stroke's selection met with the one before it; later updates only add or take away more */
  function show() {
    const r = run!
    ctx.select(r.grown, r.applied && r.mode === 'replace' ? 'add' : r.mode)
    r.applied = true
  }

  const handler: QuickSelectHandler = {
    state,
    options: Options,
    cursor: 'crosshair',
    brushOutline: true,
    down(p) {
      const { doc } = ctx
      const layer = doc.layer.pixels
      const src = state.allLayers || !layer.width ? ctx.snapshot() : layer
      const size = doc.width * doc.height
      run = {
        mode: p.shift ? 'add' : p.alt ? 'subtract' : 'replace',
        src,
        grown: new Uint8Array(size),
        painted: new Uint8Array(size),
        sum: new Float64Array(4),
        squares: new Float64Array(4),
        n: 0,
        last: { x: p.x, y: p.y },
        applied: false,
        before: doc.selection,
      }
      dab(p.x, p.y)
      show()
    },
    move(p) {
      if (run && p.buttons) paint(p)
    },
    up() {
      run = null
    },
    cancel() {
      if (!run) return false
      ctx.setSelection(run.before)
      run = null
      return true
    },
  }
  return handler
}
