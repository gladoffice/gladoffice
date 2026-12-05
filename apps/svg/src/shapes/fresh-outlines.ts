// SPDX-License-Identifier: Apache-2.0
/**
 * Shape outlines an early build left stale, drawn again when a file opens (docs/spec/svg-editor.md,
 * Basic shapes): kept out of the file readers, which the artwork entry uses without the gallery.
 */
import type { NodeId, Project } from '../model/types'

type ShapeKit = typeof import('./shape-path')

/**
 * `project` with the outline of each of `ids` drawn again from its shape and adjustments (a
 * stale outline an early build left, readSvgFile's `staleShapes`); the gallery loads with
 * `load` (the editor passes its own loader, shapes/lazy.svelte.ts).
 */
export async function freshOutlines(
  project: Project,
  ids: readonly NodeId[],
  load: () => Promise<ShapeKit> = () => import('../shapes/shape-path'),
): Promise<Project> {
  const shapes = ids.flatMap((id) => {
    const node = Object.hasOwn(project.nodes, id) ? project.nodes[id] : undefined
    return node?.type === 'shape' ? [node] : []
  })
  if (!shapes.length) return project
  const kit = await load()
  const nodes = { ...project.nodes }
  for (const shape of shapes) nodes[shape.id] = kit.redrawShape(shape, {})
  return { ...project, nodes }
}
