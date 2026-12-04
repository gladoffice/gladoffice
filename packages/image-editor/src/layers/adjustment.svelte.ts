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
import { enqueueLayer } from '../editor/command-queue.svelte'
import type { Layer } from '../pixels'
import type { ToolContext } from '../tools/context'
import { addAdjustmentLayer, install, restructure, setAdjustment } from './model'

class AdjustmentLayerSession implements AdjustSession {
  preview = $state(true)
  private original: NonNullable<Layer['adjustment']>
  private frame = 0
  private closed = false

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
    const adjustment = { id: this.def.id, values: this.preview ? values : this.original.values }
    void enqueueLayer(
      this.ctx,
      () => {
        this.layer.adjustment = adjustment
      },
      this.layer,
    )
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.ctx.recomposite()
    })
  }
  ok(values: Values): void {
    if (this.closed) return
    this.closed = true
    this.stop()
    void enqueueLayer(
      this.ctx,
      () => {
        this.layer.adjustment = this.original
        setAdjustment(this.ctx.doc, this.layer, values, this.def.name)
      },
      this.layer,
    )
  }
  cancel(): void {
    if (this.closed) return
    this.closed = true
    this.stop()
    void enqueueLayer(
      this.ctx,
      () => {
        this.layer.adjustment = this.original
        this.onCancel()
        this.ctx.recomposite()
      },
      this.layer,
    )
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
  const session = new AdjustmentLayerSession(ctx, layer, def, onCancel)
  ctx.dialog(
    Dialog,
    {
      def,
      values: structuredClone(layer.adjustment!.values),
      session,
    },
    { replaced: () => session.cancel() },
  )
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
  const creation = ctx.doc.history.last
  await editAdjustment(ctx, layer, () => {
    if (ctx.doc.history.cancelLast(creation)) return ctx.doc.changed()
    const active = ctx.doc.layers[ctx.doc.active]
    const at = ctx.doc.layers.indexOf(layer)
    // gone already, or the last layer left: a picture always keeps a layer (Busy)
    if (at < 0 || ctx.doc.layers.length < 2) return
    restructure(ctx.doc, 'deleteLayer', () => {
      ctx.doc.layers.splice(at, 1)
      if (active && active !== layer) ctx.doc.active = ctx.doc.layers.indexOf(active)
      else {
        ctx.doc.active = Math.min(at, ctx.doc.layers.length - 1)
        ctx.doc.target = 'pixels'
      }
    })
  })
}
