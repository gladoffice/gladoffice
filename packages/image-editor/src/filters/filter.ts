// SPDX-License-Identifier: Apache-2.0
// A filter of the Filter menu (docs/spec/image-editor.md, More adjustments and filters):
// its fields, its defaults and its pixel map. The dialog previews it through the adjustments'
// session (on the active layer or its mask, inside the selection, weighted by the mask); OK
// is one undo step named after the filter and Ctrl/⌘+Alt+F repeats it with the same values.
import type { FilterDef, FilterValues } from './def'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { Session } from '../adjust/session.svelte'
import type { AdjustSession } from '../adjust/registry'
import type { ToolContext } from '../tools/context'
import FilterDialog from './FilterDialog.svelte'

export type { FilterDef, FilterValues } from './def'

/** every filter's module (`src/filters/<name>.ts`), each loaded when its menu row is first chosen */
const filterModules = import.meta.glob<{ default: FilterDef }>(['./*.ts', '!./filter.ts', '!./def.ts', '!./blur.ts'])

/**
 * The filter `src/filters/<name>.ts`. The Filter menu's rows load it through this chunk, so
 * the editor's first open holds no import of a filter (docs/spec/image-editor.md, Budgets).
 */
export async function loadFilter(name: string): Promise<FilterDef> {
  return (await filterModules[`./${name}.ts`]!()).default
}

/** false (and a notice) when the active layer has no pixels: a group or an adjustment layer */
function hasPixels(ctx: ToolContext): boolean {
  // a locked layer refuses, and says so (Layer model › Lock)
  if (ctx.doc.lockedLayer()) return false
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
    if (!this.session.preview) return this.session.show(null)
    // a large image previews on a copy at the zoom: its pixel distances scale with it
    const at = (k: number) => {
      const scaled = { ...values }
      for (const f of this.def.fields) if (f.kind === 'range' && f.px) scaled[f.key] = Number(values[f.key]) * k
      return this.def.render(scaled)
    }
    this.session.show(this.def.render(values), at)
  }
  /** OK: the busy state paints first, then the filter runs on the full image (shell.md, Long actions) */
  async ok(values: FilterValues): Promise<void> {
    const ctx = this.ctx
    ctx.busy = true
    try {
      await nextPaint()
      this.session.ok(this.def.render(values))
      remember(ctx, this.def, values)
    } finally {
      ctx.busy = false
    }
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
