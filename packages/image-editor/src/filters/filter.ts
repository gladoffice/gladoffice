// SPDX-License-Identifier: Apache-2.0
// A filter of the Filter menu (docs/spec/image-editor.md, More adjustments and filters):
// its fields, its defaults and its pixel map. The dialog previews it through the adjustments'
// session (on the active layer or its mask, inside the selection, weighted by the mask); OK
// is one undo step named after the filter and Ctrl/⌘+Alt+F repeats it with the same values.
// The preview and OK run the pixel map in the filter worker (Off the page, `./run.ts`).
import { applied, type FilterDef, type FilterValues } from './def'
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { Layer } from '../pixels'
import { filterWhole } from '../outside'
import { Session } from '../adjust/session.svelte'
import type { AdjustSession } from '../adjust/registry'
import { lateText } from '../late/strings.svelte'
import type { CommandSurface, ToolContext } from '../tools/context'
import FilterDialog from './FilterDialog.svelte'
import { filtered, inWorker, smartFiltered } from './run'

export type { FilterDef, FilterValues } from './def'
export { loadFilter } from './load'

/** false (and a notice) when the active layer has no pixels: a group or an adjustment layer */
export function hasPixels(ctx: ToolContext, layer: Layer = ctx.doc.layer): boolean {
  // a locked layer refuses, and says so (Layer model › Lock)
  if (ctx.doc.lockedLayer(layer)) return false
  if (layer.pixels.width) return true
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
  shown: FilterValues,
  session: Session,
): Promise<void> {
  const layer = session.surface.target()
  // a layer locked while the dialog was open: its preview goes, the layer stays as it is
  if (!layer || !hasPixels(ctx, layer)) return session.cancel()
  const values = applied(def, shown)
  ctx.hold('filter')
  const signal = ctx.cancellable()
  const say = (share: number) =>
    ctx.notice(lateText(ctx.lang ?? 'en', 'applyingFilter', { percent: ctx.percent(share) }))
  try {
    say(0)
    await nextPaint()
    if (def.layered) {
      const { addFiltered, plain } = await import('../photo/masked-layer')
      if (plain(ctx.doc, layer)) {
        const made = await filtered(def, { ...values, asLayer: true }, layer.pixels, signal, say)
        session.cancel()
        const { selection } = session.surface
        const amount = Number(values.amount)
        addFiltered(ctx.doc, def.name, ctx.t(def.name), made, layer, amount, selection)
        return remember(ctx, def, values)
      }
    }
    // no selection: the filter runs on the whole layer, its pixels outside the canvas too
    const whole = session.surface.selection ? null : filterWhole(ctx.doc, layer, def, values)
    const result = await smartFiltered(def, values, whole?.pixels ?? layer.pixels, signal, say)
    session.ok((_, dst) => dst.data.set(result.data), whole)
    remember(ctx, def, values)
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
    session.cancel()
  } finally {
    ctx.notice('')
    ctx.release('filter')
  }
}

/** Called within a reserved turn, including Find Edges from the Filter menu. */
export function filterLayer(
  ctx: ToolContext,
  def: FilterDef,
  values: FilterValues,
  surface?: CommandSurface,
): Promise<void> {
  return runOnLayer(ctx, def, values, new Session(ctx, def.name, surface))
}

/** Repeat Filter reserves a turn before it reads the pixels. */
export function applyFilter(ctx: ToolContext, def: FilterDef, values: FilterValues): Promise<void> {
  // a pending crop or transform is applied first in the turn: the filter then reads the
  // document it leaves (Busy)
  const surface = ctx.doc.requestSurface(!!ctx.pending)
  return ctx.enqueue(() => runOnLayer(ctx, def, values, new Session(ctx, def.name, surface())), {
    finish: true,
  })
}

function remember(ctx: ToolContext, def: FilterDef, values: FilterValues): void {
  const kept = { ...values }
  ctx.setLastFilter?.((c) => (def.repeat ? def.repeat(c, kept) : applyFilter(c, def, kept)))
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
    surface: CommandSurface,
  ) {
    this.session = new Session(ctx, def.name, surface)
  }
  get preview(): boolean {
    return this.session.preview
  }
  set preview(on: boolean) {
    this.session.preview = on
  }
  /**
   * the values with their pixel distances scaled by `k`, for a preview on a scaled copy; `scale`
   * tells a filter whose look depends on more than distances (Film grain) the copy's scale
   */
  private scaled(values: FilterValues, k: number): FilterValues {
    const scaled: FilterValues = k < 1 ? { ...values, scale: k } : { ...values }
    for (const f of this.def.fields)
      if (f.kind === 'range' && f.px) scaled[f.key] = Number(values[f.key]) * k
    return scaled
  }
  show(values: FilterValues): void {
    if (!this.session.surface.target() || !this.session.preview) {
      this.stopRun()
      return this.session.show(null)
    }
    if (!inWorker(this.def)) {
      // a large image previews on a copy at the zoom: its pixel distances scale with it
      return this.session.show(this.def.render(values, this.def.data), (k) =>
        this.def.render(this.scaled(values, k), this.def.data),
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
    await this.ctx.enqueue(() => runOnLayer(this.ctx, this.def, values, this.session))
  }
  cancel(): void {
    this.stopRun()
    this.session.cancel()
  }
}

/** the filter dialog's session, for a dialog of its own (Auto Enhance) */
export const filterSession = (
  ctx: ToolContext,
  def: FilterDef,
  surface: CommandSurface,
): AdjustSession => new FilterSession(ctx, def, surface)

/** opens the filter's dialog beside the canvas */
export function openFilter(
  ctx: ToolContext,
  def: FilterDef,
  surface = ctx.doc.captureSurface(),
): void {
  const layer = surface.target()
  if (!layer || !hasPixels(ctx, layer)) return
  ctx.dialog(FilterDialog, { def, session: new FilterSession(ctx, def, surface) })
}
