// SPDX-License-Identifier: Apache-2.0
// Shape layers in the document (docs/spec/image-editor.md, Layer model › Shape layers): a new
// shape layer, a redraw from a changed source, and the Move tool's side of a move or a free
// transform (`shapeMoves`, set as this module loads). Loaded with the shape tools, the Pen's
// Make shape, or a document that has a shape layer.
import { withShape, type PictureDoc } from '../doc'
import { shapeMoves } from '../editor/transform'
import type { Step } from '../history'
import type { Key } from '../i18n'
import type { Layer } from '../pixels'
import { drawShape, mapShape, type ShapeSource } from './model'

/** the first of name(1), name(2)… that no layer has */
export function numbered(doc: PictureDoc, name: (n: number) => string): string {
  const taken = new Set(doc.layers.map((l) => l.name))
  let n = 1
  while (taken.has(name(n))) n++
  return name(n)
}

/** a new shape layer above the active one, drawn from `shape`, one step named `label`; it becomes active */
export function addShapeLayer(doc: PictureDoc, shape: ShapeSource, name: string, label: Key): Layer {
  const layer = doc.addLayer(drawShape(shape, doc.width, doc.height), name, label)
  layer.shape = shape
  return layer
}

/**
 * `layer` redrawn from `shape`, one undo step `label` that brings back the old shape and
 * pixels, joined to `join` while that is still the last step (a run of option changes).
 * Returns the step, or null when the layer is locked.
 */
export function setShape(doc: PictureDoc, layer: Layer, shape: ShapeSource, label: Key, join?: Step | null): Step | null {
  if (doc.lockedLayer(layer)) return null
  const edit = doc.begin(label, layer, true)
  edit.touchAll()
  layer.pixels.data.set(drawShape(shape, doc.width, doc.height).data)
  withShape(edit, layer, shape)
  return doc.commitInto(edit, join)
}

// a Move drag, nudge or free transform of the active shape layer: the geometry is mapped and
// the layer redrawn from it, crisp, in the Move's own step
shapeMoves.map = (doc, edit, box, quad) => {
  const layer = doc.layer
  const shape = mapShape(layer.shape!, box, quad)
  layer.pixels.data.set(drawShape(shape, doc.width, doc.height).data)
  withShape(edit, layer, shape)
}
