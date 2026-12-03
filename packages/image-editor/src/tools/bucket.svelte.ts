// SPDX-License-Identifier: Apache-2.0
// Paint bucket (docs/spec/image-editor.md, Paint tools): a click fills, with the foreground
// colour, the pixels within the tolerance of the clicked colour, connected to it or everywhere,
// inside the selection; All layers compares against the visible picture.
import { fillSelected, selectByColor } from '../selection'
import type { ToolFactory, ToolHandler } from './context'
import BucketOptions from './paint/BucketOptions.svelte'

export interface BucketState {
  /** 0–100 */
  tolerance: number
  contiguous: boolean
  /** 1–100 */
  opacity: number
  allLayers: boolean
}
export interface BucketHandler extends ToolHandler {
  state: BucketState
}

export const bucket: ToolFactory = (ctx): BucketHandler => {
  const state = $state<BucketState>({
    tolerance: 15,
    contiguous: true,
    opacity: 100,
    allLayers: false,
  })
  return {
    state,
    cursor: 'crosshair',
    options: BucketOptions,
    down: (p) =>
      ctx.track(() => {
        const { doc } = ctx
        const area = selectByColor(
          state.allLayers ? ctx.snapshot() : doc.layer.pixels,
          p.x,
          p.y,
          state.tolerance,
          state.contiguous,
        )
        const k = state.opacity / 100
        let any = false
        for (let i = 0; i < area.length; i++) {
          if (!area[i]) continue
          area[i] = Math.round(area[i]! * k * (doc.selection ? doc.selection[i]! / 255 : 1))
          any ||= area[i]! > 0
        }
        if (any) doc.edit('bucket', (pixels) => fillSelected(pixels, area, ctx.rgb('foreground')))
      }),
    move() {},
    up() {},
    amount(percent) {
      state.opacity = percent
      return true
    },
  }
}
