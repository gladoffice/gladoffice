// SPDX-License-Identifier: Apache-2.0
/**
 * The agent's gallery shapes (docs/spec/svg-editor.md, AI and Basic shapes): `addShape` and
 * `update` of a shape layer, with the Design editor's shape names (`resolveShapeId`).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import type { Project, SceneNode, ShapeNode, Transform } from '../model/types'
import {
  SHAPE_ID_NOTE,
  isShapeId,
  newShapeNode,
  redrawShape,
  resolveShapeId,
} from '../shapes/shape-path'

type Fields = Record<string, unknown>

/** The gallery id a name means, or an error listing the names. */
function shapeIdOf(name: unknown): string {
  const id = typeof name === 'string' ? resolveShapeId(name) : undefined
  if (!id) throw new OpError(`unknown shape "${String(name)}"; ${SHAPE_ID_NOTE}`)
  return id
}

function adjustOf(value: unknown): Record<string, number> | undefined {
  if (value === undefined) return undefined
  const entries = typeof value === 'object' && value !== null ? Object.entries(value) : null
  if (!entries || entries.some(([, v]) => typeof v !== 'number' || !Number.isFinite(v)))
    throw new OpError('adjust takes numbers by name, e.g. {"adj":25000}')
  return Object.fromEntries(entries) as Record<string, number>
}

/**
 * The shape an `addShape` op adds; `shared` is what every add op takes (name, paint,
 * opacity, transform), its x and y the top left corner.
 */
export function shapeFromOp(
  op: Fields,
  id: string,
  shared: { transform?: Partial<Transform> } & Partial<Omit<SceneNode, 'transform'>>,
): ShapeNode {
  const { transform, ...rest } = shared
  const node = newShapeNode(
    shapeIdOf(op.shapeId),
    {
      x: transform?.x ?? 0,
      y: transform?.y ?? 0,
      width: op.width as number,
      height: op.height as number,
    },
    { id, ...(op.adjust !== undefined ? { adjust: adjustOf(op.adjust) } : {}) },
  )
  return { ...node, ...rest, transform: { ...node.transform, ...transform } } as ShapeNode
}

/** `update` of a shape layer: its size, adjustments or shape, the outline drawn again. */
export function updateShape(project: Project, node: ShapeNode, op: Fields): Project {
  if (op.shapeId === undefined && !isShapeId(node.shapeId))
    throw new OpError(`"${node.shapeId}" is not a shape of this gallery; give shapeId`)
  const next = redrawShape(node, {
    ...(op.shapeId !== undefined ? { shapeId: shapeIdOf(op.shapeId) } : {}),
    ...(op.width !== undefined ? { width: op.width as number } : {}),
    ...(op.height !== undefined ? { height: op.height as number } : {}),
    ...(op.adjust !== undefined ? { adjust: adjustOf(op.adjust) } : {}),
  })
  return { ...project, nodes: { ...project.nodes, [node.id]: next } }
}
