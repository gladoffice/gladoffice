// SPDX-License-Identifier: Apache-2.0
// Shape layers in the document (docs/spec/image-editor.md, Layer model › Shape layers): a new
// shape layer, a redraw from a changed source, and the Move tool's side of a move or a free
// transform (`shapeMoves`, set as this module loads). Loaded with the shape tools, the Pen's
// Make shape, or a document that has a shape layer.
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { Step, TileEdit } from '../history'
import type { Key } from '../i18n'
import { OUTSIDE_REACH, splitWhole, withOutside, type Outside } from '../outside'
import type { Layer, Pixels } from '../pixels'
import { boxQuad, type Box } from '../transform'
import {
  drawShape,
  mapShape,
  outlines,
  type ShapeSource,
  type StrokeAlign,
  type StrokeCap,
  type StrokeJoin,
} from './model'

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
  /** the stroke's caps and corners, and its dashes in stroke widths (null: solid) */
  strokeCap: StrokeCap
  strokeJoin: StrokeJoin
  strokeDash: number[] | null
  /** the rounded rectangle's corner radius */
  radius: number
  /** the polygon's sides, 3–12 */
  sides: number
  /** the star's points, 3–12 */
  points: number
}

type Stroke = NonNullable<ShapeSource['stroke']>

/** `stroke` with its look from the options; the defaults (inside, round, solid) are not written */
function styled(
  stroke: Stroke,
  s: Pick<ShapeState, 'strokeAlign' | 'strokeCap' | 'strokeJoin' | 'strokeDash'>,
): Stroke {
  const { align: _a, cap: _c, join: _j, dash: _d, ...rest } = stroke
  return {
    ...rest,
    ...(s.strokeAlign === 'inside' ? {} : { align: s.strokeAlign }),
    ...(s.strokeCap === 'round' ? {} : { cap: s.strokeCap }),
    ...(s.strokeJoin === 'round' ? {} : { join: s.strokeJoin }),
    ...(s.strokeDash?.length ? { dash: s.strokeDash } : {}),
  }
}

/** the look of `stroke` as options */
const lookOf = (stroke: Stroke) => ({
  strokeAlign: stroke.align ?? 'inside',
  strokeCap: stroke.cap ?? 'round',
  strokeJoin: stroke.join ?? 'round',
  strokeDash: stroke.dash ?? null,
})

/** a stroke from the options */
export const strokeOf = (s: ShapeState): Stroke =>
  styled({ color: s.strokeColor, width: s.width }, s)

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
  const look = { strokeAlign: c.strokeAlign, strokeCap: c.strokeCap, strokeJoin: c.strokeJoin }
  const changed = Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined))
  if (stroke && (Object.keys(changed).length || c.strokeDash !== undefined))
    stroke = styled(stroke, {
      ...lookOf(stroke),
      ...changed,
      ...(c.strokeDash !== undefined ? { strokeDash: c.strokeDash } : {}),
    })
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
  const drawn = drawWhole(shape, doc.width, doc.height)
  const layer = doc.addLayer(drawn.pixels, name, label)
  if (drawn.outside) layer.outside = drawn.outside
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
  redrawWhole(doc, edit, layer, shape)
  return doc.commitInto(edit, join)
}

/**
 * `layer` redrawn from `shape` in `edit`: its canvas part, and what reaches past the canvas
 * within OUTSIDE_REACH as its outside (Pixels outside the canvas)
 */
function redrawWhole(doc: PictureDoc, edit: TileEdit, layer: Layer, shape: ShapeSource) {
  const drawn = drawWhole(shape, doc.width, doc.height)
  layer.pixels.data.set(drawn.pixels.data)
  withOutside(edit, layer, drawn.outside)
  withShape(edit, layer, shape)
}

/** `shape` drawn over a `width` × `height` canvas and as far past it as it reaches, within OUTSIDE_REACH */
function drawWhole(
  shape: ShapeSource,
  width: number,
  height: number,
): { pixels: Pixels; outside?: Outside } {
  const pad = Math.ceil(shape.stroke?.width ?? 0) + 2
  const points = outlines(shape.geometry).flatMap((o) => o.points)
  const r = OUTSIDE_REACH
  const at = (v: number[], low: boolean, edge: number) =>
    low
      ? Math.max(-r, Math.min(0, Math.floor(Math.min(...v)) - pad))
      : Math.min(edge + r, Math.max(edge, Math.ceil(Math.max(...v)) + pad))
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const box: Box = points.length
    ? [at(xs, true, 0), at(ys, true, 0), at(xs, false, width), at(ys, false, height)]
    : [0, 0, width, height]
  const [x0, y0, x1, y1] = box
  if (!x0 && !y0 && x1 === width && y1 === height)
    return { pixels: drawShape(shape, width, height) }
  const moved = mapShape(shape, [0, 0, 1, 1], boxQuad([-x0, -y0, 1 - x0, 1 - y0]))
  return splitWhole({ x: x0, y: y0, pixels: drawShape(moved, x1 - x0, y1 - y0) }, width, height)
}

// a Move drag, nudge or free transform of the active shape layer: the geometry is mapped and
// the layer redrawn from it, crisp, in the Move's own step
shapeMoves.map = (doc, edit, box, quad, layer) => {
  redrawWhole(doc, edit, layer, mapShape(layer.shape!, box, quad))
}
