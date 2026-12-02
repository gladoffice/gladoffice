// SPDX-License-Identifier: Apache-2.0
// Rasterizing a shape or text layer (docs/spec/image-editor.md, Layer model › Shape layers;
// Tools › Text stays editable): Layer › Rasterize layer, and the question a pixel tool's press
// on a shape or text layer asks first.
// Loaded on use.
import type { PictureDoc } from '../doc'
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'
import Question from '../Question.svelte'
import { dropSource } from './drop-source'

/** the active layer's shape or text source dropped, its pixels kept: one undo step 'rasterizeLayer' */
export function rasterizeLayer(doc: PictureDoc): void {
  const layer = doc.layers[doc.active]
  if (!layer || !(layer.shape || layer.text) || doc.lockedLayer(layer)) return
  doc.settle()
  dropSource(doc, layer)
}

/** "This shape (or text) layer must be rasterized before proceeding…" with Cancel and Rasterize, centred */
export function askRasterize(ed: EditorState): void {
  ed.ctx.dialog(Question, {
    kind: 'rasterize',
    title: ed.t('rasterizeLayer'),
    message: lateText(ed.code, ed.doc.layer.text ? 'rasterizeTextQuestion' : 'rasterizeQuestion'),
    yes: lateText(ed.code, 'rasterize'),
    no: ed.t('cancel'),
    primary: 'yes',
    done: (yes: boolean) => {
      if (yes) rasterizeLayer(ed.doc)
    },
  })
  ed.dialogCentred = true
}
