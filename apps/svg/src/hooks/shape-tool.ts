// SPDX-License-Identifier: Apache-2.0
/**
 * The Shape tool on the canvas (docs/spec/svg-editor.md, Basic shapes): a drag draws the
 * picked gallery shape in the dragged box, a click inserts it at the default size, and a
 * resize by the selection handles draws the outline again at the new size.
 */
import { MAX_SHAPE_SIZE } from '../model/factories'
import { normalizedBox } from '../model/geometry'
import type { NodeId, Project, ShapeNode, Transform, Vec2 } from '../model/types'
import { shapeKit } from '../shapes/lazy.svelte'
import type { NodePropsPatch } from '../store/commands'

/** The shape a drag from `start` to `end` draws (already constrained); null before the gallery loads. */
export function drawnShape(
  shapeId: string,
  start: Vec2,
  end: Vec2,
  zoom: number,
): ShapeNode | null {
  const kit = shapeKit.current
  if (!kit) return null
  const box = normalizedBox(start, end)
  // under 2 screen px both ways it was a click: the default size, centred on it
  if (box.width < 2 / zoom && box.height < 2 / zoom) {
    const size = kit.DEFAULT_SHAPE_SIZE
    return kit.newShapeNode(shapeId, {
      x: start.x - size / 2,
      y: start.y - size / 2,
      width: size,
      height: size,
    })
  }
  return kit.newShapeNode(shapeId, box)
}

/**
 * The shape layers a resize draws again at their new sizes, as it starts: of the layers the
 * gesture moves (`ids`, none inside another), the shapes the loaded gallery lists (any other
 * keeps its outline and takes the transform); only these limit the gesture (gestureFactors).
 */
export function shapeSnapshots(project: Project, ids: readonly NodeId[]): Map<NodeId, ShapeNode> {
  const shapes = new Map<NodeId, ShapeNode>()
  const kit = shapeKit.current
  if (!kit) return shapes
  for (const id of ids) {
    const node = Object.hasOwn(project.nodes, id) ? project.nodes[id] : undefined
    if (node?.type === 'shape' && kit.isShapeId(node.shapeId)) shapes.set(id, node)
  }
  return shapes
}

type Range = [number, number]

/**
 * The resize factors a gesture takes, one rule for one layer or several: each shape allows,
 * per axis, the factors that keep its shown side from 1 px to MAX_SHAPE_SIZE (as
 * bakeShapeScale draws it); the gesture clamps one factor per axis, or one for both when
 * `proportional`, into what every shape allows, so all layers scale alike about the fixed
 * point. An axis no factor fits is null: the caller holds the gesture (svg-editor.md, Basic
 * shapes).
 */
export function gestureFactors(
  shapes: Iterable<ShapeNode>,
  factors: Vec2,
  proportional = false,
): { x: number | null; y: number | null } {
  let rx: Range = [0, Infinity]
  let ry: Range = [0, Infinity]
  // the factors that keep a side within the limits (a zero side is never baked)
  const within = ([low, high]: Range, shown: number): Range =>
    shown === 0 ? [low, high] : [Math.max(low, 1 / shown), Math.min(high, MAX_SHAPE_SIZE / shown)]
  for (const shape of shapes) {
    rx = within(rx, shape.width * Math.abs(shape.transform.scaleX))
    ry = within(ry, shape.height * Math.abs(shape.transform.scaleY))
  }
  if (proportional) rx = ry = [Math.max(rx[0], ry[0]), Math.min(rx[1], ry[1])]
  const clamp = (factor: number, [low, high]: Range) =>
    low > high ? null : Math.sign(factor) * Math.min(high, Math.max(low, Math.abs(factor)))
  return { x: clamp(factors.x, rx), y: clamp(factors.y, ry) }
}

/**
 * A resized shape's patch: its new size and outline in place of the scale, the scale ±1
 * (before the gallery has loaded, the scale as any layer's). The handles and the Properties
 * panel both resize through it.
 */
export function resizedShapePatch(shape: ShapeNode, transform: Transform): NodePropsPatch {
  const kit = shapeKit.current
  if (!kit) return { transform }
  return redrawnPatch(kit.bakeShapeScale({ ...shape, transform }))
}

/**
 * The Properties panel's W or H of a shape (its shown size, scale included): the scale
 * turned into size as a handle resize does (resizedShapePatch), then the outline drawn at the
 * new size with its top left corner kept; null before the gallery has loaded.
 */
export function shapeSizePatch(
  shape: ShapeNode,
  axis: 'width' | 'height',
  size: number,
): NodePropsPatch | null {
  const kit = shapeKit.current
  if (!kit || !kit.isShapeId(shape.shapeId)) return null
  const unscaled = { ...shape, ...resizedShapePatch(shape, shape.transform) } as ShapeNode
  return redrawnPatch(kit.redrawShape(unscaled, { [axis]: size }))
}

function redrawnPatch(shape: ShapeNode): NodePropsPatch {
  return {
    transform: shape.transform,
    width: shape.width,
    height: shape.height,
    d: shape.d,
    ...(shape.attrs ? { attrs: shape.attrs } : {}),
  }
}
