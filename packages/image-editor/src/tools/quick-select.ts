// SPDX-License-Identifier: Apache-2.0
// Quick selection (docs/spec/image-editor.md, More selection tools), loaded when first
// chosen: painting with a round brush (Size) selects the painted pixels and grows from them
// over neighbouring pixels whose colour is near the mean colour under the brush so far
// (./select2/grow.ts, which the agent's quickSelect shares). It samples the active layer, or
// the visible picture with Sample all layers. Shift adds to the selection, Alt subtracts, a
// plain stroke replaces it.
import type { SelectMode } from '../selection'
import type { ToolFactory, ToolHandler } from './context'
import { QuickGrow } from './select2/grow'
import { QuickSelectOptions } from './select2/options.svelte'
import Options from './select2/QuickSelectOptions.svelte'

export interface QuickSelectHandler extends ToolHandler {
  state: QuickSelectOptions
}

export const quickSelect: ToolFactory = (ctx) => {
  const state = new QuickSelectOptions()
  let run: {
    mode: SelectMode
    grow: QuickGrow
    applied: boolean
    before: Uint8Array | null
    /** the pointer's points since the last paint, and the frame that paints them */
    pending: { x: number; y: number }[]
    frame: number
  } | null = null

  /** dabs from the last point along the points gathered since, a quarter of the brush apart, then shows the selection */
  function paint() {
    const r = run!
    if (r.frame) cancelAnimationFrame(r.frame)
    r.frame = 0
    const points = r.pending
    r.pending = []
    r.grow.size = ctx.brush.size
    for (const point of points) r.grow.to(point.x, point.y)
    if (points.length) show()
  }

  /** the stroke's selection met with the one before it; later updates only add or take away more */
  function show() {
    const r = run!
    ctx.select(r.grow.grown, r.applied && r.mode === 'replace' ? 'add' : r.mode)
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
      run = {
        mode: p.shift ? 'add' : p.alt ? 'subtract' : 'replace',
        grow: new QuickGrow(src, ctx.brush.size, p.x, p.y),
        applied: false,
        before: doc.selection,
        pending: [],
        frame: 0,
      }
      show()
    },
    move(p) {
      if (!run || !p.buttons) return
      // the moves are gathered and painted once a frame (Off the page)
      for (const point of p.points.length ? p.points : [p])
        run.pending.push({ x: point.x, y: point.y })
      if (!run.frame) {
        const stroke = run
        run.frame = requestAnimationFrame(() => {
          void ctx.enqueue(
            () => {
              if (run === stroke) paint()
            },
            { press: false, finish: false },
          )
        })
      }
    },
    up() {
      // what is left paints before the stroke ends
      if (run) paint()
      run = null
    },
    cancel() {
      if (!run) return false
      if (run.frame) cancelAnimationFrame(run.frame)
      ctx.setSelection(run.before)
      run = null
      return true
    },
  }
  return handler
}
