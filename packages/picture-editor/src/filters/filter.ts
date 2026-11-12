// SPDX-License-Identifier: Apache-2.0
// A filter of the Filter menu (docs/spec/picture-editor.md, More adjustments and filters):
// its fields, its defaults and its pixel map. The dialog previews it through the adjustments'
// session (on the active layer or its mask, inside the selection, weighted by the mask); OK
// is one undo step named after the filter and Ctrl/⌘+Alt+F repeats it with the same values.
import type { FilterDef, FilterValues } from './def'
import { Session } from '../adjust/session.svelte'
import type { AdjustSession } from '../adjust/registry'
import type { ToolContext } from '../tools/context'
import FilterDialog from './FilterDialog.svelte'

export { defineFilter, type Field, type FilterDef, type FilterValues } from './def'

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
