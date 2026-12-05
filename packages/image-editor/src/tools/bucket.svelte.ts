// SPDX-License-Identifier: Apache-2.0
// Paint bucket (docs/spec/image-editor.md, Paint tools): a click fills, with the foreground
// colour, the pixels within the tolerance of the clicked colour, connected to it or everywhere,
// inside the selection; All layers compares against the visible picture. Without Anti-alias
// (Pixel art) the fill is hard: a pixel selected at 50 % or more is filled fully.
import { capturePaintTarget } from '../editor/lock'
import { bounds, fillSelected, selectByColor } from '../selection'
import type { ToolFactory, ToolHandler } from './context'
import BucketOptions from './paint/BucketOptions.svelte'

export interface BucketState {
  /** 0–100 */
  tolerance: number
  contiguous: boolean
  /** 1–100 */
  opacity: number
  allLayers: boolean
  /** off: the filled pixels are hard (Pixel art) */
  antiAlias: boolean
}
export interface BucketHandler extends ToolHandler {
  state: BucketState
}

/** the bucket's Tolerance and Anti-alias as Pixel art mode wants them, on or off */
const modeDefaults = (on: boolean) => ({ tolerance: on ? 0 : 15, antiAlias: !on })

export const bucket: ToolFactory = (ctx): BucketHandler => {
  const state = $state<BucketState>({
    ...modeDefaults(ctx.doc.pixelArt),
    contiguous: true,
    opacity: 100,
    allLayers: false,
  })
  return {
    state,
    cursor: 'crosshair',
    options: BucketOptions,
    down(p) {
      const target = capturePaintTarget(ctx)
      const { doc } = ctx
      const color = ctx.rgb('foreground')
      const area = selectByColor(
        state.allLayers ? ctx.snapshot() : doc.layer.pixels,
        p.x,
        p.y,
        state.tolerance,
        state.contiguous,
      )
      const k = state.opacity / 100
      for (let i = 0; i < area.length; i++) {
        if (!area[i]) continue
        const selected = doc.selection ? doc.selection[i]! / 255 : 1
        area[i] = Math.round(area[i]! * k * (state.antiAlias ? selected : selected >= 0.5 ? 1 : 0))
      }
      return ctx.enqueue(() => {
        const layer = target()
        if (!layer) return
        const box = bounds(area, doc.width, doc.height)
        if (box) doc.edit('bucket', (pixels) => fillSelected(pixels, area, color), layer, box)
      })
    },
    move() {},
    up() {},
    amount(percent) {
      state.opacity = percent
      return true
    },
    pixelArt(on) {
      Object.assign(state, modeDefaults(on))
    },
  }
}
