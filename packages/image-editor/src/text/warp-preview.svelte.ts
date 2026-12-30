// SPDX-License-Identifier: Apache-2.0
// Warp Text's live preview (docs/spec/image-editor.md, Tools › Text: Warp Text), as the
// adjustment and filter dialogs preview (src/adjust/session.svelte.ts): the warped lettering
// is lent to the canvas at most once a frame, the layer keeps its pixels until OK, which
// redraws the text with its warp as one step; Cancel leaves it as it was.
import { Session } from '../adjust/session.svelte'
import type { Layer, Pixels } from '../pixels'
import type { ToolContext } from '../tools/context'
import { contentBox, type Box } from '../transform'
import { warpInto, type TextWarp } from './warp'

export class WarpPreview {
  private session: Session
  /** the lettering without its warp and its box, drawn once as the dialog opens */
  private base: { pixels: Pixels; box: Box | null } | null = null
  private latest: TextWarp | null | undefined
  /** where the last preview drew in the session's reused picture: cleared before the next */
  private drawn: Box | null = null
  private closed = false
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
        this.base = { pixels, box: contentBox(pixels) }
        if (this.latest !== undefined) this.show(this.latest)
      })
  }
  get preview(): boolean {
    return this.session.preview
  }
  set preview(on: boolean) {
    this.session.preview = on
  }
  /** the text with this warp (none: unwarped) on the canvas; the warp itself runs in the frame */
  show(warp: TextWarp | null): void {
    this.latest = warp
    const base = this.base
    if (!base || this.closed) return
    this.session.show((_, dst) => {
      if (!warp || !base.box) {
        dst.data.set(base.pixels.data)
        this.drawn = [0, 0, dst.width, dst.height]
        return
      }
      if (this.drawn) clear(dst, this.drawn)
      this.drawn = warpInto(base.pixels, base.box, warp, dst)
    })
  }
  /** OK: the text redrawn with the warp as its own step (none when the warp is unchanged) */
  async ok(warp: TextWarp | null): Promise<void> {
    this.close()
    const { layer, ctx } = this
    await ctx.enqueue(async () => {
      if (!layer.text || !ctx.doc.layers.includes(layer)) return
      const { rewarpText } = await import('./commit')
      if (await rewarpText(ctx.doc, layer, warp)) (await import('./open')).tellPsdLoss(ctx)
    })
  }
  cancel(): void {
    this.close()
  }
  private close(): void {
    this.closed = true
    this.session.cancel()
  }
}

function clear(p: Pixels, [x0, y0, x1, y1]: Box): void {
  for (let y = y0; y < y1; y++) p.data.fill(0, (y * p.width + x0) * 4, (y * p.width + x1) * 4)
}
