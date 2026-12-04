// SPDX-License-Identifier: Apache-2.0
/**
 * The Shape tool on the canvas (docs/spec/svg-editor.md, Basic shapes): a drag draws the
 * picked gallery shape in the dragged box, a click inserts it at the default size, and a
 * resize by the selection handles draws the outline again at the new size.
 */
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

/** The selected shape layers as a resize starts, to draw again at their new sizes. */
export function shapeSnapshots(
  project: Project,
  ids: readonly NodeId[],
): Record<NodeId, ShapeNode> {
  const shapes: Record<NodeId, ShapeNode> = {}
  for (const id of ids) {
    const node = project.nodes[id]
    if (node?.type === 'shape') shapes[id] = node
  }
  return shapes
}

/**
 * A resized shape's patch: its new size and outline in place of the scale (before the
 * gallery has loaded, the scale as any layer's).
 */
export function resizedShapePatch(shape: ShapeNode, transform: Transform): NodePropsPatch {
  const kit = shapeKit.current
  if (!kit) return { transform }
  const baked = kit.bakeShapeScale({ ...shape, transform })
  return {
    transform: baked.transform,
    width: baked.width,
    height: baked.height,
    d: baked.d,
    ...(baked.attrs ? { attrs: baked.attrs } : {}),
  }
}
