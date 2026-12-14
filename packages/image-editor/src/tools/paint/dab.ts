// SPDX-License-Identifier: Apache-2.0
// The brush-like paint tools (blur, sharpen, dodge, burn; docs/spec/image-editor.md, Paint
// tools): the brush's dabs, smoothing, pen pressure, size and hardness, the selection mask and
// one undo step a stroke, with a filter of their own under each dab.
import type { TileEdit } from '../../history'
import type { Key } from '../../i18n'
import { Smoother, type DabFilter } from '../../paint'
import type { Stroke } from '../../stroke'
import type { Pixels } from '../../pixels'
import type { ToolContext, ToolHandler, ToolPointer } from '../context'
import DabOptions from './DabOptions.svelte'
import { filterStroke } from './filters'

/** the options of a brush-like tool besides size and hardness: Strength, or Range and Exposure */
export interface DabState {
  strength?: number
  range?: 'shadows' | 'midtones' | 'highlights'
  exposure?: number
}

export interface DabHandler<S extends DabState> extends ToolHandler {
  state: S
}

/**
 * A brush-like tool. `filter` makes the change under the dabs of a stroke on `pixels`, `alt()`
 * telling whether Alt is held now; `label` names the step from Alt at the start of the stroke;
 * the digit keys set `amount` (the state's field given).
 */
export function dabTool<S extends DabState>(
  ctx: ToolContext,
  state: S,
  amount: 'strength' | 'exposure',
  label: (alt: boolean) => Key,
  filter: (pixels: Pixels, alt: () => boolean) => DabFilter,
): DabHandler<S> {
  let stroke: { s: Stroke; edit: TileEdit; smoother: Smoother } | null = null
  let alt = false
  const to = (p: ToolPointer) => {
    const { s, smoother } = stroke!
    alt = p.alt
    for (const q of p.points) {
      const [x, y] = smoother.push(q.x, q.y, q.pressure)
      s.to(x, y, q.pressure)
    }
    ctx.recomposite(s.box)
  }
  return {
    state,
    cursor: 'crosshair',
    brushOutline: true,
    options: DabOptions,
    down(p) {
      const { doc, brush } = ctx
      alt = p.alt
      const pixels = doc.layer.pixels
      const edit = doc.begin(label(p.alt))
      if (!edit) return
      const s = filterStroke(
        pixels,
        edit,
        brush.size,
        brush.hardness / 100,
        doc.selection,
        filter(pixels, () => alt),
      )
      stroke = { s, edit, smoother: new Smoother(brush.smoothing / 100, ctx.view.zoom) }
      to(p)
    },
    move(p) {
      if (stroke) to(p)
    },
    up() {
      if (!stroke) return
      // the pen catches up with the pointer (Smoothing); the commit recomposites the picture
      const end = stroke.smoother.end()
      if (end) stroke.s.to(...end)
      ctx.doc.commit(stroke.edit)
      stroke = null
    },
    amount(percent) {
      state[amount] = percent
      return true
    },
  }
}
