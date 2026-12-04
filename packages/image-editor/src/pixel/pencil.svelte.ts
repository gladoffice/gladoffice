// SPDX-License-Identifier: Apache-2.0
// The Pencil (docs/spec/image-editor.md, Pixel art): a square tip of whole pixels in the exact
// foreground colour, no anti-aliasing; the right button erases exactly; Shift-click draws a
// line from the last point, Alt-click picks the visible colour. One undo step a stroke.
import type { TileEdit } from '../history'
import type { ToolFactory, ToolHandler } from '../tools/context'
import PencilOptions from './PencilOptions.svelte'
import { PixelStroke } from './stroke'
import './mode'

export interface PencilState {
  /** the tip's side in whole pixels, 1–64 */
  size: number
}
export interface PencilHandler extends ToolHandler {
  state: PencilState
}

export const pencil: ToolFactory = (ctx): PencilHandler => {
  const state = $state<PencilState>({ size: 1 })
  let stroke: { s: PixelStroke; edit: TileEdit } | null = null
  /** the last pixel of the last stroke (Shift-click) */
  let last: [number, number] | null = null
  return {
    state,
    cursor: 'crosshair',
    rightButton: true,
    options: PencilOptions,
    down(p) {
      const { doc } = ctx
      if (p.alt) {
        // Alt-click: the visible colour into the foreground
        const picture = ctx.snapshot()
        const x = Math.floor(p.x)
        const y = Math.floor(p.y)
        if (x < 0 || y < 0 || x >= picture.width || y >= picture.height) return
        const i = (y * picture.width + x) * 4
        ctx.colors.foreground = `#${[...picture.data.subarray(i, i + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
        return
      }
      if (doc.layer.kind) return ctx.notice(ctx.t('noPixels'))
      const erase = p.button === 2
      // on a layer mask the right button hides (black), as erasing a mask does
      const onMask = doc.layer !== doc.layers[doc.active]
      const color = erase
        ? onMask
          ? ([0, 0, 0, 255] as const)
          : ([0, 0, 0, 0] as const)
        : ([...ctx.rgb('foreground'), 255] as const)
      const edit = doc.begin('pencil')
      if (!edit) return
      const s = new PixelStroke(doc.layer.pixels, edit, state.size, color, doc.selection)
      if (p.shift && last) s.last = last
      s.to(p.x, p.y)
      stroke = { s, edit }
      ctx.recomposite(s.box)
    },
    move(p) {
      if (!stroke || !p.buttons) return
      for (const q of p.points.length ? p.points : [p]) stroke.s.to(q.x, q.y)
      ctx.recomposite(stroke.s.box)
    },
    up(p) {
      if (!stroke) return
      stroke.s.to(p.x, p.y)
      last = stroke.s.last
      ctx.doc.commit(stroke.edit)
      stroke = null
    },
    cancel() {
      if (!stroke) return false
      stroke.edit.finish()?.undo()
      stroke = null
      ctx.recomposite()
      return true
    },
    amount() {
      return false
    },
  }
}
