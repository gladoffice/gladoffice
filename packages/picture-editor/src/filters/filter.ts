// SPDX-License-Identifier: Apache-2.0
// A filter of the Filter menu (docs/spec/picture-editor.md, More adjustments and filters):
// its fields, its defaults and its pixel map. The dialog previews it through the adjustments'
// session (on the active layer or its mask, inside the selection, weighted by the mask); OK
// is one undo step named after the filter and Ctrl/⌘+Alt+F repeats it with the same values.
import type { Key } from '../i18n'
import type { Render } from '../adjust/maths'
import { Session } from '../adjust/session.svelte'
import type { AdjustSession } from '../adjust/registry'
import type { ToolContext } from '../tools/context'
import FilterDialog from './FilterDialog.svelte'

/** a filter's values: numbers for sliders, an option's key for a choice, flags for boxes */
export type FilterValues = Record<string, number | string | boolean>

export type Field =
  | { key: Key; kind: 'range'; min: number; max: number; step?: number }
  | { key: Key; kind: 'choice'; options: readonly Key[] }
  | { key: Key; kind: 'check' }

export interface FilterDef {
  /** its name, a dictionary key: the menu row and the undo step */
  name: Key
  defaults(): FilterValues
  /** the dialog's fields, in order */
  fields: readonly Field[]
  /** the filter with these values: reads `src`, writes `dst` of the same size */
  render(values: FilterValues): Render
}

/** types a filter's definition */
export function defineFilter<V extends FilterValues>(def: {
  name: Key
  defaults(): V
  fields: readonly Field[]
  render(values: V): Render
}): FilterDef {
  return def as unknown as FilterDef
}

/** false (and a notice) when the active layer has no pixels: a group or an adjustment layer */
function hasPixels(ctx: ToolContext): boolean {
  if (ctx.doc.layer.pixels.width) return true
  ctx.notice(ctx.t('noPixels'))
  return false
}

/** applies the filter as one undo step and remembers it for Ctrl/⌘+Alt+F */
export function applyFilter(ctx: ToolContext, def: FilterDef, values: FilterValues): void {
  if (!hasPixels(ctx)) return
  new Session(ctx, def.name).ok(def.render(values))
  remember(ctx, def, values)
}

function remember(ctx: ToolContext, def: FilterDef, values: FilterValues): void {
  const kept = { ...values }
  ctx.setLastFilter?.((c) => applyFilter(c, def, kept))
}

/** the dialog's side: Preview, OK and Cancel over the session */
class FilterSession implements AdjustSession {
  private session: Session
  constructor(
    private ctx: ToolContext,
    private def: FilterDef,
  ) {
    this.session = new Session(ctx, def.name)
  }
  get preview(): boolean {
    return this.session.preview
  }
  set preview(on: boolean) {
    this.session.preview = on
  }
  show(values: FilterValues): void {
    this.session.show(this.session.preview ? this.def.render(values) : null)
  }
  ok(values: FilterValues): void {
    this.session.ok(this.def.render(values))
    remember(this.ctx, this.def, values)
  }
  cancel(): void {
    this.session.cancel()
  }
}

/** opens the filter's dialog beside the canvas */
export function openFilter(ctx: ToolContext, def: FilterDef): void {
  if (!hasPixels(ctx)) return
  ctx.dialog(FilterDialog, { def, session: new FilterSession(ctx, def) })
}
