// SPDX-License-Identifier: Apache-2.0
// A render of an AI op on the active layer: its whole, or the selected canvas pixels
// (docs/spec/image-editor.md, Pixels outside the canvas).
import { bounds, masked, type Render } from '../adjust/maths'
import type { PictureDoc } from '../doc'
import type { FilterValues } from '../filters/def'
import type { Key } from '../i18n'
import { applyWhole, filterWhole } from '../outside'
import { blank } from '../pixels'

/** what the active layer's render runs on: its whole with nothing selected, else null, its canvas part (`filterWhole`) */
export const wholeOf = (
  doc: PictureDoc,
  filter?: Parameters<typeof filterWhole>[2],
  values?: FilterValues,
) => (doc.selection ? null : filterWhole(doc, doc.layer, filter, values))

/** `render` on the active layer (or its mask) inside the selection, one step named `label` */
export function renderOn(doc: PictureDoc, label: Key, render: Render, whole = wholeOf(doc)): void {
  const src = whole?.pixels ?? doc.layer.pixels
  const dst = blank(src.width, src.height)
  render(src, dst)
  if (whole) return applyWhole(doc, label, doc.layer, whole, dst)
  if (doc.selection) masked(src, dst, doc.selection)
  const box = doc.selection
    ? bounds(doc.selection, doc.width, doc.height)
    : [0, 0, doc.width, doc.height]
  if (box) doc.edit(label, (p) => p.data.set(dst.data), doc.layer, [...box])
}
