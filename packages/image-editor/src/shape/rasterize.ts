// SPDX-License-Identifier: Apache-2.0
// Rasterizing a shape or text layer (docs/spec/image-editor.md, Layer model › Shape layers;
// Tools › Text stays editable): Layer › Rasterize layer, and the question a pixel tool's press
// on a shape or text layer asks first; Smart Upscale & Enhance drops the source of such a layer
// in its own step (../size/upscale.ts). Loaded on use.
import type { PictureDoc } from '../doc'
import type { ToolContext } from '../tools/context'
import { lateText } from '../late/strings.svelte'
import type { Layer } from '../pixels'
import Question from '../Question.svelte'

/** `layer`'s shape or text source dropped, its pixels kept, as one undo step 'rasterizeLayer' */
export function dropSource(doc: PictureDoc, layer: Layer): void {
  if (!doc.mayWrite()) return
  const { shape, text } = layer
  const drop = () => {
    delete layer.shape
    delete layer.text
  }
  drop()
  doc.record({
    label: 'rasterizeLayer',
    bytes: 0,
    undo: () => {
      if (shape) layer.shape = shape
      if (text) layer.text = text
    },
    redo: drop,
  })
}

/** Drop the requested source after pending operations, preserving its current pixels for Undo. */
export function rasterizeLayer(
  doc: PictureDoc,
  target: ReturnType<PictureDoc['captureTarget']>,
): void {
  doc.settle()
  const layer = target()
  if (layer && (layer.shape || layer.text) && !doc.lockedLayer(layer)) dropSource(doc, layer)
}

/** "This shape (or text) layer must be rasterized before proceeding…" with Cancel and Rasterize, centred */
export function askRasterize(
  ctx: ToolContext,
  target: ReturnType<PictureDoc['captureTarget']>,
): void {
  const layer = target()
  if (!(layer?.text || layer?.shape)) return
  const lang = ctx.lang ?? 'en'
  ctx.dialog(
    Question,
    {
      kind: 'rasterize',
      title: ctx.t('rasterizeLayer'),
      message: lateText(lang, layer.text ? 'rasterizeTextQuestion' : 'rasterizeQuestion'),
      yes: lateText(lang, 'rasterize'),
      no: ctx.t('cancel'),
      primary: 'yes',
      done: (yes: boolean) => {
        if (yes) void ctx.enqueue(() => rasterizeLayer(ctx.doc, target))
      },
    },
    { centred: true },
  )
}
