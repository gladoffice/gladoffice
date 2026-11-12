// SPDX-License-Identifier: Apache-2.0
/** @gladoffice/scene3d-core/mesh: polygon modelling without a DOM (docs/spec/scene3d.md, Phase 2: modelling). */
export {
  MESH_LIMITS,
  MeshEditError,
  assertValid,
  cloneMesh,
  describeMesh,
  faceArea,
  faceCentre,
  faceNormal,
  isClosed,
  pos,
  topology,
  triangleCount,
  validate,
  vertexCount,
  type EditMesh,
  type Face,
  type MeshDescription,
  type Topology,
} from './mesh'
export {
  WELD_DISTANCE,
  fromGeometry,
  toGeometry,
  triangulate,
  type ToGeometryOptions,
} from './convert'
export {
  boxSelect,
  combineSelection,
  convertSelection,
  edgeLoop,
  edgeRing,
  selectAll,
  selectLinked,
  selectNone,
  selectedEdges,
  selectedFaces,
  selectedVerts,
  type MeshSelection,
  type Rect,
  type SelectMode,
} from './select'
export type { ToolResult } from './tool'
export { transform, transformMatrix, type TransformParams } from './transform'
export { extrude, inset, type ExtrudeParams, type InsetParams } from './extrude'
export { bevel, type BevelParams } from './bevel'
export { loopCut, type LoopCutParams } from './loopcut'
export { merge, type MergeParams } from './merge'
export { deleteElements, dissolve, fill, type DeleteParams, type DissolveParams } from './topo'
export { flip, recalcNormals, shade, subdivide, type ShadeParams } from './subdivide'
export {
  MESH_TOOLS,
  MeshEditRejected,
  applyMeshEdit,
  checkEdit,
  describeGeometry,
  runEdit,
  type MeshEdit,
  type MeshEditResult,
  type MeshTool,
} from './edit'
