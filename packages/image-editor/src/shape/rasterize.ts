// SPDX-License-Identifier: Apache-2.0
// Rasterizing a shape or text layer (docs/spec/image-editor.md, Layer model › Shape layers;
// Tools › Text stays editable): Layer › Rasterize layer, and the question a pixel tool's press
// on a shape or text layer asks first; Smart Upscale & Enhance drops the source of such a layer
// in its own step (../size/upscale.ts). Loaded on use.
import type { PictureDoc } from '../doc'
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'
import type { Layer } from '../pixels'
import Question from '../Question.svelte'

/** `layer`'s shape or text source dropped, its pixels kept, as one undo step 'rasterizeLayer' */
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

/**
 * `layer`'s shape or text source dropped (by default the active layer's), its pixels kept:
 * one undo step 'rasterizeLayer'; a layer no longer in the picture is left alone
 */
export function rasterizeLayer(doc: PictureDoc, layer = doc.layers[doc.active]): void {
  if (
    !layer ||
    !doc.layers.includes(layer) ||
    !(layer.shape || layer.text) ||
    doc.lockedLayer(layer)
  )
    return
  doc.settle()
  dropSource(doc, layer)
}

/** "This shape (or text) layer must be rasterized before proceeding…" with Cancel and Rasterize, centred */
export function askRasterize(ed: EditorState): void {
  // the layer asked for: Rasterize acts on it, whichever is chosen while the question is open
  const layer = ed.doc.layers[ed.doc.active]
  ed.ctx.dialog(Question, {
    kind: 'rasterize',
    title: ed.t('rasterizeLayer'),
    message: lateText(ed.code, ed.doc.layer.text ? 'rasterizeTextQuestion' : 'rasterizeQuestion'),
    yes: lateText(ed.code, 'rasterize'),
    no: ed.t('cancel'),
    primary: 'yes',
    done: (yes: boolean) => {
      if (yes) void ed.track(() => rasterizeLayer(ed.doc, layer))
    },
  })
  ed.dialogCentred = true
}
