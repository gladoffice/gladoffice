// SPDX-License-Identifier: Apache-2.0
// An adjustment on the active layer (docs/spec/image-editor.md, Adjustments): inside the
// selection when there is one, weighted by its mask. The live preview only reaches the
// canvas (the layer keeps its pixels until OK), at most once a frame; OK is one undo step.
import '../late/words'
import type { Key } from '../i18n'
import { fitInto } from '../fit-into'
import { blank, type Layer, type Pixels } from '../pixels'
import type { CommandSurface, ToolContext } from '../tools/context'
import { analyse, autoColor, autoTone } from './auto'
import { bounds, masked, type Render } from './maths'
import { applyWhole, filterWhole } from '../outside'
import {
  adjustmentDef,
  renderOf,
  type AdjustmentDef,
  type AdjustSession,
  type Values,
} from './registry'

/** the adjusted copy of the active layer, and the box it may differ in (null: an empty selection) */
function adjusted(layer: Layer, selection: Uint8Array | null, render: Render, out?: Pixels) {
  const src = layer.pixels
  const dst =
    out?.width === src.width && out.height === src.height ? out : blank(src.width, src.height)
  const box = selection
    ? bounds(selection, src.width, src.height)
    : ([0, 0, src.width, src.height] as const)
  render(src, dst)
  if (selection) masked(src, dst, selection)
  return { src, dst, box }
}

/** a layer up to this many pixels always previews at its full size */
const PREVIEW_FULL = 1 << 20

type Copy = { src?: Pixels; k?: number; small?: Pixels }

/** `src` scaled by `k`, kept in `cache` while the layer and the scale stay the same */
function copyOf(src: Pixels, k: number, cache: Copy): Pixels {
  if (cache.src !== src || cache.k !== k) {
    const w = Math.max(1, Math.round(src.width * k))
    const h = Math.max(1, Math.round(src.height * k))
    Object.assign(cache, { src, k, small: fitInto(src, w, h) })
  }
  return cache.small!
}

/** `small` scaled up into `dst` (nearest pixel) */
function enlarge(small: Pixels, dst: Pixels): void {
  const { width, height } = dst
  const xs = Int32Array.from({ length: width }, (_, x) =>
    Math.min(small.width - 1, Math.floor((x * small.width) / width)),
  )
  const s = new Uint32Array(small.data.buffer, small.data.byteOffset, small.data.length / 4)
  const d = new Uint32Array(dst.data.buffer, dst.data.byteOffset, dst.data.length / 4)
  for (let y = 0; y < height; y++) {
    const row = Math.min(small.height - 1, Math.floor((y * small.height) / height)) * small.width
    const at = y * width
    for (let x = 0; x < width; x++) d[at + x] = s[row + xs[x]!]!
  }
}

/**
 * `render` on a copy of `src` scaled by `k`, its result scaled back up into `dst` (nearest
 * pixel): what the screen shows of a large image at a zoom of `k` or less. The copy of the
 * layer is kept while the layer stays the same.
 */
function reduced(render: Render, k: number, cache: Copy): Render {
  return (src, dst) => {
    const small = copyOf(src, k, cache)
    const out = blank(small.width, small.height)
    render(small, out)
    enlarge(out, dst)
  }
}

/** a dialog's adjustment: `show` previews it on the canvas, `ok` applies it, `cancel` drops it */
export class Session {
  preview = $state(true)
  private frame = 0
  private next: Render | null = null
  /** the render at a scale, for a large layer's preview (filters, whose cost grows with the size) */
  private at: ((k: number) => Render) | undefined
  private out: Pixels | undefined
  private copy: Copy = {}

  constructor(
    private ctx: ToolContext,
    private label: Key,
    readonly surface = ctx.doc.captureSurface(),
  ) {}

  /** the scale a filter previews the layer at: 1, or the zoom's for a layer larger than PREVIEW_FULL */
  previewScale(): number {
    const { width, height } = this.ctx.doc
    return width * height > PREVIEW_FULL
      ? Math.min(1, this.ctx.view.zoom * (globalThis.devicePixelRatio || 1))
      : 1
  }
  /** the layer scaled by `k` (kept while the layer stays the same): what a large layer's preview runs on */
  layerAt(k: number): Pixels {
    const src = this.surface.target()!.pixels
    return k < 1 ? copyOf(src, k, this.copy) : src
  }
  /** shows a result made elsewhere (the filter worker) on the layer, or on `layerAt`'s copy, at the next frame */
  showResult(result: Pixels): void {
    this.show((_, dst) =>
      result.width === dst.width && result.height === dst.height
        ? dst.data.set(result.data)
        : enlarge(result, dst),
    )
  }

  /**
   * shows `render`'s result on the canvas at the next frame (the layer as it is with Preview
   * off); with `at`, a layer larger than PREVIEW_FULL previews on a copy scaled to the zoom
   */
  show(render: Render | null, at?: (k: number) => Render): void {
    this.next = render
    this.at = at
    if (this.frame) return
    this.frame = -1
    const id = requestAnimationFrame(() => {
      void this.ctx.enqueue(() => this.draw(), { finish: false, press: false })
    })
    // (a frame that ran at once has already cleared it)
    if (this.frame === -1) this.frame = id
  }
  private draw(): void {
    this.frame = 0
    if (!this.next || !this.preview) return this.ctx.recomposite()
    const k = this.at ? this.previewScale() : 1
    const render = this.at && k < 1 ? reduced(this.at(k), k, this.copy) : this.next
    const layer = this.surface.target()
    if (!layer) return
    const { dst, box } = adjusted(layer, this.surface.selection, render, this.out)
    this.out = dst
    // the composite reads the layer's pixels: it borrows the result each time it does
    this.ctx.recomposite(box ? [...box] : undefined, (part) => {
      const own = layer.pixels
      layer.pixels = dst
      try {
        return this.ctx.doc.flattenBox(part)
      } finally {
        layer.pixels = own
      }
    })
  }
  /** `given`: what `render` runs on, the layer's canvas part when null (`filterWhole`) */
  ok(render: Render, given?: ReturnType<typeof filterWhole>): void {
    this.stop()
    const layer = this.surface.target()
    if (!layer || this.ctx.doc.lockedLayer(layer)) return
    // no selection: the pixels outside the canvas change too (Pixels outside the canvas)
    const whole = this.surface.selection
      ? null
      : given === undefined
        ? filterWhole(this.ctx.doc, layer)
        : given
    if (whole) {
      const out = blank(whole.pixels.width, whole.pixels.height)
      render(whole.pixels, out)
      return applyWhole(this.ctx.doc, this.label, layer, whole, out)
    }
    const { dst, box } = adjusted(layer, this.surface.selection, render)
    if (box) this.ctx.doc.edit(this.label, (p) => p.data.set(dst.data), layer, [...box])
  }
  cancel(): void {
    this.stop()
    this.ctx.recomposite()
  }
  private stop(): void {
    if (this.frame > 0) cancelAnimationFrame(this.frame)
    this.frame = 0
    this.next = null
    this.copy = {}
  }
}

/** the Image menu's adjustment on the active layer, driven by its dialog's values */
class LayerSession implements AdjustSession {
  constructor(
    private ctx: ToolContext,
    private def: AdjustmentDef,
    private session: Session,
  ) {}
  get preview(): boolean {
    return this.session.preview
  }
  set preview(on: boolean) {
    this.session.preview = on
  }
  show(values: Values): void {
    this.session.show(this.session.preview ? renderOf(this.def, values) : null)
  }
  ok(values: Values): void {
    const render = renderOf(this.def, values)
    void this.ctx.enqueue(() => this.session.ok(render))
  }
  cancel(): void {
    this.session.cancel()
  }
}

/**
 * whether an adjustment goes in as a layer, a selection as its mask: on a picture that still has
 * the 16 bits a channel of its file, as on the pixels it would end them (16 bits a channel)
 */
async function asLayer(ctx: ToolContext, surface: CommandSurface, def: AdjustmentDef) {
  if (!ctx.doc.deep || surface.target() !== surface.stackLayer) return false
  const { deepSteps, keepsDeep } = await import('../formats/deep')
  return keepsDeep(def) && !!deepSteps(ctx.doc)
}

/** the active pixel layer an auto adjustment acts on, or undefined (a locked one says so) */
function autoTarget(ctx: ToolContext, surface: CommandSurface) {
  const layer = surface.target()
  if (!layer || ctx.doc.lockedLayer(layer)) return
  // a layer mask (not in the list) as the target is no picture to analyse
  if (layer.kind || !layer.pixels.width || !ctx.doc.layers.includes(layer))
    return void ctx.notice(ctx.t('noPixels'))
  return layer
}

/** Image › Auto Tone or Auto Color: Levels from the layer's pixels, at once, one undo step */
export async function autoLevels(
  ctx: ToolContext,
  kind: 'autoTone' | 'autoColor',
  surface: CommandSurface = ctx.doc.captureSurface(),
): Promise<void> {
  const layer = autoTarget(ctx, surface)
  if (!layer) return
  const channels = (kind === 'autoTone' ? autoTone : autoColor)(layer.pixels, surface.selection)
  const levels = adjustmentDef('levels')!
  if (await asLayer(ctx, surface, levels)) {
    const { addAdjustmentLayer, install } = await import('../layers/model')
    install(ctx.doc)
    const index = ctx.doc.layers.indexOf(layer)
    addAdjustmentLayer(ctx.doc, 'levels', { channels }, ctx.t(kind), index, surface.selection)
    return
  }
  new Session(ctx, kind, surface).ok(renderOf(levels, { channels }))
}

/** Image › Auto Enhance…: the layer analysed, its dialog run through the filter dialog's session */
export async function openAutoEnhance(
  ctx: ToolContext,
  surface: CommandSurface = ctx.doc.captureSurface(),
): Promise<void> {
  const layer = autoTarget(ctx, surface)
  if (!layer) return
  const [{ filterSession, loadFilter }, { default: Dialog }] = await Promise.all([
    import('../filters/filter'),
    import('./AutoEnhance.svelte'),
  ])
  const def = await loadFilter('auto-enhance')
  ctx.dialog(Dialog, {
    def,
    plan: analyse(layer.pixels, surface.selection),
    session: filterSession(ctx, def, surface),
  })
}

/** an Image menu adjustment: its dialog on the active layer, or at once when it has none */
export async function openAdjustment(
  ctx: ToolContext,
  id: string,
  surface: CommandSurface = ctx.doc.captureSurface(),
): Promise<void> {
  const def = adjustmentDef(id)
  // a locked layer refuses, and says so (Layer model › Lock)
  const layer = surface.target()
  if (!def || !layer || ctx.doc.lockedLayer(layer)) return
  if (await asLayer(ctx, surface, def))
    return (await import('../layers/adjustment.svelte')).newAdjustmentLayer(ctx, id, surface)
  const session = new Session(ctx, def.name, surface)
  if (!def.dialog) return session.ok(renderOf(def, def.defaults(ctx)))
  const { default: Dialog } = await def.dialog()
  ctx.dialog(Dialog, {
    def,
    values: def.defaults(ctx),
    session: new LayerSession(ctx, def, session),
  })
}
