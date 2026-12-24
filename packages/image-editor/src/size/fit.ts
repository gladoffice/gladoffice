// SPDX-License-Identifier: Apache-2.0
// Fit canvas to content (docs/spec/image-editor.md, Fit canvas to content): the canvas made
// the smallest box holding every pixel layer's content (alpha above 0), outside the canvas
// included, so it trims transparent edges and grows to pixels past them; one undo step.
import type { PictureDoc } from '../doc'
import { fitBox, reframe } from './reframe'

/** fits the canvas to the layers' content; nothing when it is empty or already fits */
export function fitCanvas(doc: PictureDoc): void {
  const box = fitBox(doc)
  if (!box || (box[0] === 0 && box[1] === 0 && box[2] === doc.width && box[3] === doc.height))
    return
  reframe(doc, box, 'fitCanvas')
}
