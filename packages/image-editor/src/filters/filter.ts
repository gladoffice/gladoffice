// SPDX-License-Identifier: Apache-2.0
// A filter of the Filter menu (docs/spec/image-editor.md, More adjustments and filters):
// its fields, its defaults and its pixel map. The dialog previews it through the adjustments'
// session (on the active layer or its mask, inside the selection, weighted by the mask); OK
// is one undo step named after the filter and Ctrl/⌘+Alt+F repeats it with the same values.
// The preview and OK run the pixel map in the filter worker (Off the page, `./run.ts`).
import type { FilterDef, FilterValues } from './def'
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { Session } from '../adjust/session.svelte'
import type { AdjustSession } from '../adjust/registry'
import { lateText } from '../late/strings.svelte'
import type { ToolContext } from '../tools/context'
import FilterDialog from './FilterDialog.svelte'
import { filtered, inWorker } from './run'

export type { FilterDef, FilterValues } from './def'
export { loadFilter } from './load'

/** false (and a notice) when the active layer has no pixels: a group or an adjustment layer */
function hasPixels(ctx: ToolContext): boolean {
  // a locked layer refuses, and says so (Layer model › Lock)
  if (ctx.doc.lockedLayer()) return false
  if (ctx.doc.layer.pixels.width) return true
  ctx.notice(ctx.t('noPixels'))
  return false
}

/**
 * Runs the filter on the full layer and applies it as one undo step: the busy state paints
 * first (shell.md, Long actions), the notice shows the share done, and its Cancel and Escape
 * stop the run with no step recorded.
 */
async function runOnLayer(
  ctx: ToolContext,
  def: FilterDef,
  values: FilterValues,
  session: Session,
  held = false,
): Promise<void> {
  if (!held) ctx.hold('filter')
  const signal = ctx.cancellable()
  const say = (share: number) =>
    ctx.notice(lateText(ctx.lang ?? 'en', 'applyingFilter', { percent: ctx.percent(share) }))
  try {
    say(0)
    await nextPaint()
    const result = await filtered(def, values, ctx.doc.layer.pixels, signal, say)
    session.ok((_, dst) => dst.data.set(result.data))
    remember(ctx, def, values)
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
    session.cancel()
  } finally {
    ctx.notice('')
    ctx.release('filter')
  }
}

/** each editor's Repeat Filter runs one after another: each filters what the one before left */
const queues = new WeakMap<ToolContext, Promise<void>>()

/** applies the filter as one undo step and remembers it for Ctrl/⌘+Alt+F */
export function applyFilter(ctx: ToolContext, def: FilterDef, values: FilterValues): Promise<void> {
  const run = (queues.get(ctx) ?? Promise.resolve()).then(() => applyNow(ctx, def, values))
  queues.set(
    ctx,
    run.catch(() => {}),
  )
  return run
}

async function applyNow(ctx: ToolContext, def: FilterDef, values: FilterValues): Promise<void> {
  if (!hasPixels(ctx)) return
  // Repeat Filter (Ctrl/⌘+Alt+F) starts as every long action does: a stroke held, a text
  // waiting for its font land first, so the filter's step never cuts into them
  await ctx.quiesce('filter')
  await runOnLayer(ctx, def, values, new Session(ctx, def.name), true)
}

function remember(ctx: ToolContext, def: FilterDef, values: FilterValues): void {
  const kept = { ...values }
  ctx.setLastFilter?.((c) => applyFilter(c, def, kept))
}

/** the dialog's side: Preview, OK and Cancel over the session */
class FilterSession implements AdjustSession {
  private session: Session
  /** the preview's run in the filter worker, and the newest values waiting for it */
  private running: AbortController | null = null
  private waiting: FilterValues | null = null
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
  /** the values with their pixel distances scaled by `k`, for a preview on a scaled copy */
  private scaled(values: FilterValues, k: number): FilterValues {
    const scaled = { ...values }
    for (const f of this.def.fields)
      if (f.kind === 'range' && f.px) scaled[f.key] = Number(values[f.key]) * k
    return scaled
  }
  show(values: FilterValues): void {
    if (!this.session.preview) {
      this.stopRun()
      return this.session.show(null)
    }
    if (!inWorker(this.def)) {
      // a large image previews on a copy at the zoom: its pixel distances scale with it
      return this.session.show(this.def.render(values), (k) =>
        this.def.render(this.scaled(values, k)),
      )
    }
    // latest wins: one run at a time, then the newest values
    this.waiting = values
    if (!this.running) void this.runPreviews()
  }
  private async runPreviews(): Promise<void> {
    while (this.waiting) {
      const values = this.waiting
      this.waiting = null
      const run = (this.running = new AbortController())
      const k = this.session.previewScale()
      try {
        const result = await filtered(
          this.def,
          this.scaled(values, k),
          this.session.layerAt(k),
          run.signal,
        )
        if (!run.signal.aborted) this.session.showResult(result)
      } catch (error) {
        if (!isPlatformCancellation(error)) throw error
      } finally {
        if (this.running === run) this.running = null
      }
      if (run.signal.aborted) return
    }
  }
  private stopRun(): void {
    this.waiting = null
    this.running?.abort()
    this.running = null
  }
  /** OK: the filter on the full layer, as one undo step */
  async ok(values: FilterValues): Promise<void> {
    this.stopRun()
    await runOnLayer(this.ctx, this.def, values, this.session)
  }
  cancel(): void {
    this.stopRun()
    this.session.cancel()
  }
}

/** opens the filter's dialog beside the canvas */
export function openFilter(ctx: ToolContext, def: FilterDef): void {
  if (!hasPixels(ctx)) return
  ctx.dialog(FilterDialog, { def, session: new FilterSession(ctx, def) })
}
