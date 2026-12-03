// SPDX-License-Identifier: Apache-2.0
// Adjustment layers (docs/spec/image-editor.md, Layer model): New adjustment layer adds one
// and opens its adjustment's dialog; a double-click opens it again with its values. The
// dialog is the Image menu's (`AdjustmentDef.dialog`); here OK changes the layer's values as
// one undo step instead of the pixels.
import {
  adjustmentDef,
  type AdjustmentDef,
  type AdjustSession,
  type Values,
} from '../adjust/registry'
import type { Layer } from '../pixels'
import type { ToolContext } from '../tools/context'
import { addAdjustmentLayer, install, setAdjustment } from './model'

class AdjustmentLayerSession implements AdjustSession {
  preview = $state(true)
  private original: NonNullable<Layer['adjustment']>
  private frame = 0

  constructor(
    private ctx: ToolContext,
    private layer: Layer,
    private def: AdjustmentDef,
    /** after Cancel (a new layer is taken back) */
    private onCancel: () => void = () => {},
  ) {
    this.original = layer.adjustment!
  }

  show(values: Values): void {
    this.layer.adjustment = {
      id: this.def.id,
      values: this.preview ? values : this.original.values,
    }
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.ctx.recomposite()
    })
  }
  ok(values: Values): void {
    this.stop()
    this.layer.adjustment = this.original
    void this.ctx.enqueue(() => setAdjustment(this.ctx.doc, this.layer, values, this.def.name))
  }
  cancel(): void {
    this.stop()
    this.layer.adjustment = this.original
    this.ctx.recomposite()
    this.onCancel()
  }
  private stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame)
    this.frame = 0
  }
}

/** opens the adjustment layer's dialog with its values (a double-click on its row) */
export async function editAdjustment(
  ctx: ToolContext,
  layer: Layer,
  onCancel?: () => void,
): Promise<void> {
  const def = layer.adjustment && adjustmentDef(layer.adjustment.id)
  if (!def?.dialog) return
  const { default: Dialog } = await def.dialog()
  ctx.dialog(Dialog, {
    def,
    values: structuredClone(layer.adjustment!.values),
    session: new AdjustmentLayerSession(ctx, layer, def, onCancel),
  })
}

/** New adjustment layer: the layer (one step), then its dialog; Cancel takes the layer back */
export async function newAdjustmentLayer(
  ctx: ToolContext,
  id: string,
  surface = ctx.doc.captureSurface(),
): Promise<void> {
  const def = adjustmentDef(id)
  const index = ctx.doc.layers.indexOf(surface.stackLayer)
  if (!def || index < 0 || !surface.target()) return
  install(ctx.doc)
  const layer = addAdjustmentLayer(
    ctx.doc,
    def.id,
    def.defaults(ctx),
    ctx.t(def.name),
    index,
    surface.selection,
  )
  await editAdjustment(ctx, layer, () => ctx.undo())
}
