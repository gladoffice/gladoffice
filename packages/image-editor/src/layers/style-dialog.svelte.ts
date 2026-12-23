// SPDX-License-Identifier: Apache-2.0
// The Layer style dialog's session (docs/spec/image-editor.md, Layer styles): the dialog's
// values preview on the layer at most once a frame; OK sets the style as one undo step,
// Cancel leaves the layer as it was. Loaded with the dialog, on first use.
import type { AdjustSession, Values } from '../adjust/registry'
import type { Layer, LayerStyle } from '../pixels'
import type { ToolContext } from '../tools/context'
import { enqueueLayer } from '../editor/command-queue.svelte'
import { install, setStyle } from './model'
import { EFFECTS, STYLE_DEFAULTS, type EffectName } from './style'

/** the dialog's values: every effect with its fields and whether it is on */
export type StyleValues = { [K in EffectName]: NonNullable<LayerStyle[K]> & { on: boolean } }

/** a style as the dialog's values (an effect that is off keeps its defaults) */
export function valuesOf(style: LayerStyle | undefined): StyleValues {
  return Object.fromEntries(
    EFFECTS.map((name) => [
      name,
      { ...STYLE_DEFAULTS[name], ...(style?.[name] ?? {}), on: !!style?.[name] },
    ]),
  ) as StyleValues
}

/** the dialog's values as a style: the effects that are on */
function styleOf(values: StyleValues): LayerStyle | undefined {
  const style: Record<string, unknown> = {}
  for (const name of EFFECTS) {
    const { on, ...fields } = values[name]
    if (on) style[name] = fields
  }
  return Object.keys(style).length ? (style as LayerStyle) : undefined
}

class StyleSession implements AdjustSession {
  preview = $state(true)
  private original: LayerStyle | undefined
  private frame = 0

  constructor(
    private ctx: ToolContext,
    private layer: Layer,
  ) {
    this.original = layer.style
  }

  private set(style: LayerStyle | undefined): void {
    if (style) this.layer.style = style
    else delete this.layer.style
  }
  show(values: Values): void {
    const style = this.preview ? styleOf(values as StyleValues) : this.original
    void enqueueLayer(this.ctx, () => this.set(style), this.layer)
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.ctx.recomposite()
    })
  }
  ok(values: Values): void {
    this.stop()
    const style = styleOf(values as StyleValues)
    void enqueueLayer(
      this.ctx,
      (i) => {
        this.set(this.original)
        setStyle(this.ctx.doc, i, style)
        this.original = this.layer.style
        this.ctx.recomposite()
      },
      this.layer,
    )
  }
  cancel(): void {
    this.stop()
    void enqueueLayer(
      this.ctx,
      () => {
        this.set(this.original)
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

/** Layer style…: the dialog for the active pixel layer, with its style */
export async function openLayerStyle(ctx: ToolContext): Promise<void> {
  const layer = ctx.doc.layers[ctx.doc.active]
  if (!layer || layer.kind || ctx.doc.lockedLayer(layer)) return
  install(ctx.doc)
  const { default: Dialog } = await import('./LayerStyle.svelte')
  ctx.dialog(
    Dialog,
    () => ({ values: valuesOf(layer.style), session: new StyleSession(ctx, layer) }),
    { previews: true },
  )
}
