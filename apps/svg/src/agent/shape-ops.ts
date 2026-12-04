// SPDX-License-Identifier: Apache-2.0
/**
 * The agent's gallery shapes (docs/spec/svg-editor.md, AI and Basic shapes): `addShape` and
 * `update` of a shape layer, with the Design editor's shape names (`resolveShapeId`). The
 * gallery is large, so a batch loads it only when it has a shape op (`applySvgOps`).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import type { Project, SceneNode, ShapeNode, Transform } from '../model/types'

type Fields = Record<string, unknown>
export type ShapeKit = typeof import('../shapes/shape-path')

/** The gallery: the chunk the editor's flyout loads (its own loader keeps editor state, shapes/lazy.svelte.ts). */
export const importShapeKit = (): Promise<ShapeKit> => import('../shapes/shape-path')

/** Whether a batch needs the gallery: it adds a shape, or it updates a drawing with shapes. */
export function needsShapeKit(project: Project, ops: unknown[]): boolean {
  const names = new Set(ops.map((raw) => (raw as { op?: unknown } | null)?.op))
  if (names.has('addShape')) return true
  return names.has('update') && Object.values(project.nodes).some((node) => node.type === 'shape')
}

function kitOf(kit: ShapeKit | undefined): ShapeKit {
  if (!kit) throw new Error('the shape gallery was not loaded for this batch (applySvgOps)')
  return kit
}

/** The gallery id a name means, or an error listing the names. */
function shapeIdOf(kit: ShapeKit, name: unknown): string {
  const id = typeof name === 'string' ? kit.resolveShapeId(name) : undefined
  if (!id) throw new OpError(`unknown shape "${String(name)}"; ${kit.SHAPE_ID_NOTE}`)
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
  loaded: ShapeKit | undefined,
  op: Fields,
  id: string,
  shared: { transform?: Partial<Transform> } & Partial<Omit<SceneNode, 'transform'>>,
): ShapeNode {
  const kit = kitOf(loaded)
  const { transform, ...rest } = shared
  const node = kit.newShapeNode(
    shapeIdOf(kit, op.shapeId),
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
export function updateShape(
  loaded: ShapeKit | undefined,
  project: Project,
  node: ShapeNode,
  op: Fields,
): Project {
  const kit = kitOf(loaded)
  if (op.shapeId === undefined && !kit.isShapeId(node.shapeId))
    throw new OpError(`"${node.shapeId}" is not a shape of this gallery; give shapeId`)
  const next = kit.redrawShape(node, {
    ...(op.shapeId !== undefined ? { shapeId: shapeIdOf(kit, op.shapeId) } : {}),
    ...(op.width !== undefined ? { width: op.width as number } : {}),
    ...(op.height !== undefined ? { height: op.height as number } : {}),
    ...(op.adjust !== undefined ? { adjust: adjustOf(op.adjust) } : {}),
  })
  return { ...project, nodes: { ...project.nodes, [node.id]: next } }
}
