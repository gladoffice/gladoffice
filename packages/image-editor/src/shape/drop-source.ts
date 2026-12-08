// SPDX-License-Identifier: Apache-2.0
// Rasterizing a shape or text layer (docs/spec/image-editor.md, Layer model › Shape layers;
// Tools › Text stays editable): the model side of Layer › Rasterize layer, without the
// question's dialog (./rasterize.ts), so the agent's rasterizeLayer runs it on the command line;
// Smart Upscale & Enhance drops the source of such a layer in its own step (../size/upscale.ts).
import type { PictureDoc } from '../doc'
import type { Layer } from '../pixels'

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
