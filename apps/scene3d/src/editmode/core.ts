// SPDX-License-Identifier: Apache-2.0
/**
 * Edit mode's door into `@gladoffice/scene3d-core` (docs/spec/scene3d.md, Phase 2:
 * modelling): `./mesh` and the overlay's types. Only edit mode imports this module, so
 * `./mesh` is never in the editor's first open.
 */
import type { BufferGeometry, Mesh } from 'three'
import { meshParts } from '@gladoffice/scene3d-core/doc'

export {
  MeshEditError,
  MeshEditRejected,
  applyMeshEdit,
  boxSelect,
  combineSelection,
  convertSelection,
  fromGeometry,
  selectAll,
  selectLinked,
  selectNone,
  selectedEdges,
  selectedFaces,
  selectedVerts,
  vertexCount,
  type EditMesh,
  type MeshEdit,
  type MeshSelection,
  type MeshTool,
  type SelectMode,
} from '@gladoffice/scene3d-core/mesh'
export type { BooleanMode } from '@gladoffice/scene3d-core/doc'
export type { EditOverlay, EditPick } from '@gladoffice/scene3d-core/view'

/** the mesh a `mesh` operation with `part` edits, of a node's three.js object */
export const partOf = (object: unknown, part: number): Mesh | undefined =>
  object ? meshParts(object as Mesh)[part] : undefined

/** how many parts a node has */
export const partCount = (object: unknown): number =>
  object ? meshParts(object as Mesh).length : 0

export type Geometry = BufferGeometry
