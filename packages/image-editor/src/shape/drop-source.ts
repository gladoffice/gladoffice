// SPDX-License-Identifier: Apache-2.0
// A shape or text layer's source dropped, its pixels kept, as one undo step 'rasterizeLayer'
// (docs/spec/image-editor.md, Layer model › Shape layers): Layer › Rasterize layer
// (./rasterize.ts) and Smart Upscale & Enhance's result on such a layer (../size/upscale.ts).
import type { PictureDoc } from '../doc'
import type { Layer } from '../pixels'

export function dropSource(doc: PictureDoc, layer: Layer): void {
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
