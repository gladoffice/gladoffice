// SPDX-License-Identifier: Apache-2.0
/** What every tool returns, and the checks every tool ends with. */
import { assertValid, checkLimit, compact, triangleCount, type EditMesh } from './mesh'
import type { MeshSelection } from './select'

export interface ToolResult {
  mesh: EditMesh
  /** the selection after the tool: usually what it made */
  selection: MeshSelection
}

/**
 * Drops unused vertices, renumbers the selection's vertices to match, checks the mesh is
 * valid and within the triangle limit. Face ids in `selection` must already be final.
 */
export function finish(mesh: EditMesh, selection: MeshSelection, what: string): ToolResult {
  const map = compact(mesh)
  const v = (i: number) => (i >= 0 && i < map.length ? map[i] : -1)
  const out: MeshSelection = { mode: selection.mode }
  if (selection.verts) out.verts = selection.verts.map(v).filter((i) => i >= 0)
  if (selection.edges)
    out.edges = selection.edges
      .map(([a, b]): [number, number] => [v(a), v(b)])
      .filter(([a, b]) => a >= 0 && b >= 0)
  if (selection.faces) out.faces = selection.faces.slice()
  assertValid(mesh, what)
  checkLimit(triangleCount(mesh))
  return { mesh, selection: out }
}
