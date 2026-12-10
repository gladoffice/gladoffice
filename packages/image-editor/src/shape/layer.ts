// SPDX-License-Identifier: Apache-2.0
// Shape layers in the document (docs/spec/image-editor.md, Layer model › Shape layers): a new
// shape layer, a redraw from a changed source, and the Move tool's side of a move or a free
// transform (`shapeMoves`, set as this module loads). Loaded with the shape tools, the Pen's
// Make shape, or a document that has a shape layer.
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { Step } from '../history'
import type { Key } from '../i18n'
import type { Layer } from '../pixels'
import { drawShape, mapShape, type ShapeSource, type StrokeAlign } from './model'

/** the shape tools' options (tools/shapes.svelte.ts) */
export interface ShapeState {
  /** a fill, in `fillColor` (the foreground colour until one is picked) */
  fill: boolean
  fillColor: string | null
  /** a stroke inside the edge, in `strokeColor` */
  stroke: boolean
  strokeColor: string
  /** the stroke's width, or the line's and the arrow's, 1–100 px */
  width: number
  /** where a closed shape's stroke lies against its edge */
  strokeAlign: StrokeAlign
  /** the rounded rectangle's corner radius */
  radius: number
  /** the polygon's sides, 3–12 */
  sides: number
  /** the star's points, 3–12 */
  points: number
}

/** a stroke from the options (inside the edge, the default, is not written) */
export const strokeOf = (s: ShapeState): NonNullable<ShapeSource['stroke']> => ({
  color: s.strokeColor,
  width: s.width,
  ...(s.strokeAlign === 'inside' ? {} : { align: s.strokeAlign }),
})

/** `src` with the options' change applied (the options bar's Edit shape, and the agent's editShape) */
export function changedShape(
  src: ShapeSource,
  c: Partial<ShapeState>,
  s: ShapeState,
  foreground: string,
): ShapeSource {
  const g = src.geometry
  let { fill, stroke } = src
  let geometry = g
  if (c.fillColor) fill = c.fillColor
  if (c.fill !== undefined) fill = c.fill ? (fill ?? s.fillColor ?? foreground) : null
  if (c.strokeColor)
    stroke = stroke
      ? { ...stroke, color: c.strokeColor }
      : strokeOf({ ...s, strokeColor: c.strokeColor })
  if (c.stroke !== undefined) stroke = c.stroke ? (stroke ?? strokeOf(s)) : null
  if (c.strokeAlign !== undefined && stroke) {
    const { align: _, ...rest } = stroke
    stroke = c.strokeAlign === 'inside' ? rest : { ...rest, align: c.strokeAlign }
  }
  if (c.width !== undefined) {
    if (g.kind === 'line' || g.kind === 'arrow') geometry = { ...g, width: c.width }
    else if (stroke) stroke = { ...stroke, width: c.width }
  }
  if (c.radius !== undefined && g.kind === 'rounded') geometry = { ...g, radius: c.radius }
  if (c.sides !== undefined && g.kind === 'polygon') geometry = { ...g, sides: c.sides }
  if (c.points !== undefined && g.kind === 'star') geometry = { ...g, points: c.points }
  return { geometry, fill, stroke }
}

/** the first of name(1), name(2)… that no layer has */
export function numbered(doc: PictureDoc, name: (n: number) => string): string {
  const taken = new Set(doc.layers.map((l) => l.name))
  let n = 1
  while (taken.has(name(n))) n++
  return name(n)
}

/** a new shape layer above the active one, drawn from `shape`, one step named `label`; it becomes active */
export function addShapeLayer(
  doc: PictureDoc,
  shape: ShapeSource,
  name: string,
  label: Key,
): Layer {
  const layer = doc.addLayer(drawShape(shape, doc.width, doc.height), name, label)
  layer.shape = shape
  return layer
}

/**
 * `layer` redrawn from `shape`, one undo step `label` that brings back the old shape and
 * pixels, joined to `join` while that is still the last step (a run of option changes).
 * Returns the step, or null when the layer is locked.
 */
export function setShape(
  doc: PictureDoc,
  layer: Layer,
  shape: ShapeSource,
  label: Key,
  join?: Step | null,
): Step | null {
  if (doc.lockedLayer(layer)) return null
  const edit = doc.begin(label, layer, true)
  if (!edit) return null
  edit.touchAll()
  layer.pixels.data.set(drawShape(shape, doc.width, doc.height).data)
  withShape(edit, layer, shape)
  return doc.commitInto(edit, join)
}

// a Move drag, nudge or free transform of the active shape layer: the geometry is mapped and
// the layer redrawn from it, crisp, in the Move's own step
shapeMoves.map = (doc, edit, box, quad, layer) => {
  const shape = mapShape(layer.shape!, box, quad)
  layer.pixels.data.set(drawShape(shape, doc.width, doc.height).data)
  withShape(edit, layer, shape)
}
