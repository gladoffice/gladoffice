// SPDX-License-Identifier: Apache-2.0
// An adjustment on the active layer (docs/spec/picture-editor.md, Adjustments): inside the
// selection when there is one, weighted by its mask. The live preview only reaches the
// canvas (the layer keeps its pixels until OK), at most once a frame; OK is one undo step.
import type { Key } from '../i18n'
import { blank, type Pixels } from '../pixels'
import type { ToolContext } from '../tools/context'
import { bounds, masked, type Render } from './maths'
import { adjustmentDef, renderOf, type AdjustmentDef, type AdjustSession, type Values } from './registry'

/** the adjusted copy of the active layer, and the box it may differ in (null: an empty selection) */
function adjusted(ctx: ToolContext, render: Render, out?: Pixels) {
  const { doc } = ctx
  const src = doc.layer.pixels
  const dst = out?.width === src.width && out.height === src.height ? out : blank(src.width, src.height)
  const box = doc.selection ? bounds(doc.selection, doc.width, doc.height) : ([0, 0, doc.width, doc.height] as const)
  render(src, dst)
  if (doc.selection) masked(src, dst, doc.selection)
  return { src, dst, box }
}

/** applies `render` to the active layer as one undo step named `label` */
export function apply(ctx: ToolContext, label: Key, render: Render): void {
  const { dst, box } = adjusted(ctx, render)
  if (box) ctx.doc.edit(label, (p) => p.data.set(dst.data), ctx.doc.layer, [...box])
}

/** a dialog's adjustment: `show` previews it on the canvas, `ok` applies it, `cancel` drops it */
export class Session {
  preview = $state(true)
  private frame = 0
  private next: Render | null = null
  private out: Pixels | undefined

  constructor(
    private ctx: ToolContext,
    private label: Key,
  ) {}

  /** shows `render`'s result on the canvas at the next frame (the layer as it is with Preview off) */
  show(render: Render | null): void {
    this.next = render
    if (this.frame) return
    this.frame = -1
    const id = requestAnimationFrame(() => this.draw())
    // (a frame that ran at once has already cleared it)
    if (this.frame === -1) this.frame = id
  }
  private draw(): void {
    this.frame = 0
    if (!this.next || !this.preview) return this.ctx.recomposite()
    const { src, dst, box } = adjusted(this.ctx, this.next, this.out)
    this.out = dst
    const layer = this.ctx.doc.layer
    // the composite reads the layer's pixels: lend it the result for this one redraw
    layer.pixels = dst
    try {
      this.ctx.recomposite(box ? [...box] : undefined)
    } finally {
      layer.pixels = src
    }
  }
  ok(render: Render): void {
    this.stop()
    apply(this.ctx, this.label, render)
  }
  cancel(): void {
    this.stop()
    this.ctx.recomposite()
  }
  private stop(): void {
    if (this.frame > 0) cancelAnimationFrame(this.frame)
    this.frame = 0
  }
}

/** the Image menu's adjustment on the active layer, driven by its dialog's values */
export class LayerSession implements AdjustSession {
  private session: Session
  constructor(
    ctx: ToolContext,
    private def: AdjustmentDef,
  ) {
    this.session = new Session(ctx, def.name)
  }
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
    this.session.ok(renderOf(this.def, values))
  }
  cancel(): void {
    this.session.cancel()
  }
}

/** an Image menu adjustment: its dialog on the active layer, or at once when it has none */
export async function openAdjustment(ctx: ToolContext, id: string): Promise<void> {
  const def = adjustmentDef(id)
  if (!def) return
  if (!def.dialog) return apply(ctx, def.name, renderOf(def, def.defaults(ctx)))
  const { default: Dialog } = await def.dialog()
  ctx.dialog(Dialog, { def, values: def.defaults(ctx), session: new LayerSession(ctx, def) })
}
