// SPDX-License-Identifier: Apache-2.0
// Warp Text's live preview (docs/spec/image-editor.md, Tools › Text: Warp Text), as the
// adjustment and filter dialogs preview (src/adjust/session.svelte.ts): the warped lettering
// is lent to the canvas at most once a frame, the layer keeps its pixels until OK, which
// redraws the text with its warp as one step; Cancel leaves it as it was.
import { Session } from '../adjust/session.svelte'
import type { Layer, Pixels } from '../pixels'
import type { ToolContext } from '../tools/context'
import { contentBox } from '../transform'
import { warpPixels, type TextWarp } from './warp'

export class WarpPreview {
  private session: Session
  /** the lettering without its warp, drawn once as the dialog opens */
  private base: Pixels | null = null
  private latest: TextWarp | null | undefined
  readonly ready: Promise<void>

  constructor(
    private ctx: ToolContext,
    private layer: Layer,
  ) {
    this.session = new Session(ctx, 'textStyle', {
      target: () => layer,
      selection: null,
      stackLayer: layer,
    })
    this.ready = import('./commit')
      .then((m) => m.unwarped(ctx.doc, layer))
      .then((pixels) => {
        this.base = pixels
        if (this.latest !== undefined) this.show(this.latest)
      })
  }
  get preview(): boolean {
    return this.session.preview
  }
  set preview(on: boolean) {
    this.session.preview = on
  }
  /** the text with this warp (none: unwarped) on the canvas */
  show(warp: TextWarp | null): void {
    this.latest = warp
    const base = this.base
    if (!base) return
    const box = contentBox(base)
    const shown = warp && box ? warpPixels(base, box, warp) : base
    this.session.show((_, dst) => dst.data.set(shown.data))
  }
  /** OK: the text redrawn with the warp, one step */
  async ok(warp: TextWarp | null): Promise<void> {
    this.session.cancel()
    const { layer, ctx } = this
    await ctx.enqueue(async () => {
      if (!layer.text || !ctx.doc.layers.includes(layer)) return
      const { textAt, restyleText } = await import('./commit')
      await restyleText(ctx, layer, () => {
        const { warp: _, ...at } = textAt(layer)
        return warp ? { ...at, warp } : at
      })
    })
  }
  cancel(): void {
    this.session.cancel()
  }
}
