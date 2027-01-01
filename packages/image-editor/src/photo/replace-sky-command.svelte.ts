// SPDX-License-Identifier: Apache-2.0
// Filter › Replace Sky… (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the sky is
// found once, in the filter worker; then the dialog's choices each come from there as layers that
// the canvas only shows, until OK puts them in the document as one step.
import '../late/words'
import { isPlatformCancellation } from '@gladoffice/platform'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { AdjustSession } from '../adjust/registry'
import { hasPixels, loadFilter } from '../filters/filter'
import type { FilterData, FilterDef } from '../filters/def'
import { filtered } from '../filters/run'
import { lateText } from '../late/strings.svelte'
import { install } from '../layers/model'
import type { Layer, Pixels } from '../pixels'
import type { CommandSurface, ToolContext } from '../tools/context'
import { insertAbove, skyLayers } from './masked-layer'
import ReplaceSky from './ReplaceSky.svelte'
import { skyName, type SkyId } from './skies'

/** a sky to put in: one of ours, or a picture of the user's own with its name */
export type SkyChoice = SkyId | { name: string; pixels: Pixels }

export class SkySession implements AdjustSession {
  preview = $state(true)
  private run: AbortController | null = null
  private made: Promise<Layer[] | null> = Promise.resolve(null)
  private closed = false

  constructor(
    private ctx: ToolContext,
    private def: FilterDef,
    private under: Layer,
    private selection: Uint8Array | null,
    private mask: FilterData,
  ) {}

  /** makes the layers for `sky`, the newest choice winning, and shows them */
  choose(sky: SkyChoice): void {
    this.run?.abort()
    const run = (this.run = new AbortController())
    this.made = this.make(sky, run.signal).catch((error) => {
      if (!isPlatformCancellation(error)) throw error
      return null
    })
    this.show()
  }
  private async make(sky: SkyChoice, signal: AbortSignal): Promise<Layer[]> {
    const { ctx, under } = this
    const own = typeof sky === 'object'
    const def = { ...this.def, data: own ? { ...this.mask, picture: sky.pixels } : this.mask }
    const made = await filtered(def, own ? {} : { sky }, under.pixels, signal)
    return skyLayers(ctx.doc, made, under, this.selection, {
      group: ctx.t('replaceSky'),
      sky: own ? sky.name : ctx.t(skyName(sky)),
      tone: ctx.t('levels'),
    })
  }
  /** draws the picture with the layers, or as it is with Preview off */
  show(): void {
    const { made } = this
    void made.then((layers) =>
      this.ctx.enqueue(
        () => {
          const { doc } = this.ctx
          const above = doc.layers.indexOf(this.under) + 1
          if (this.closed || made !== this.made) return
          if (!layers || !above || !this.preview) return this.ctx.recomposite()
          this.ctx.recomposite(undefined, (part) => {
            const own = doc.layers
            doc.layers = [...own.slice(0, above), ...layers, ...own.slice(above)]
            try {
              return doc.flattenBox(part)
            } finally {
              doc.layers = own
            }
          })
        },
        { finish: false, press: false },
      ),
    )
  }
  ok(): void {
    if (this.closed) return
    this.closed = true
    const { ctx, under } = this
    // a choice still being made is waited for
    void ctx.enqueue(async () => {
      const layers = await this.made
      const there = ctx.doc.layers.includes(under) && !ctx.doc.lockedLayer(under)
      if (layers && there) insertAbove(ctx.doc, 'replaceSky', layers, under)
      else ctx.recomposite()
    })
  }
  cancel(): void {
    if (this.closed) return
    this.closed = true
    this.run?.abort()
    this.ctx.recomposite()
  }
}

export async function replaceSky(
  ctx: ToolContext,
  surface: CommandSurface = ctx.doc.captureSurface(),
): Promise<void> {
  const layer = surface.target()
  if (!layer || !hasPixels(ctx, layer)) return
  // a layer's mask as the target is no picture
  if (layer !== surface.stackLayer) return ctx.notice(ctx.t('noPixels'))
  ctx.hold('replace-sky')
  ctx.notice(lateText(ctx.lang ?? 'en', 'applyingFilter', { percent: ctx.percent(0) }))
  const signal = ctx.cancellable()
  let notice = ''
  try {
    await nextPaint()
    const def = await loadFilter('replace-sky')
    const found = await filtered(def, {}, layer.pixels, signal)
    const { width, height, data } = found
    const mask = { width, height, data: new Uint8Array(width * height) }
    for (let q = 0; q < mask.data.length; q++) mask.data[q] = data[q * 4 + 3]!
    if (mask.data.some((v) => v > 0)) {
      install(ctx.doc)
      const session = new SkySession(ctx, def, layer, surface.selection, mask)
      ctx.dialog(ReplaceSky, { session })
    } else notice = ctx.t('skyNotFound')
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
  } finally {
    ctx.notice(notice)
    ctx.release('replace-sky')
  }
}
