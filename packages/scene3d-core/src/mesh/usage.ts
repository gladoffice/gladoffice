// SPDX-License-Identifier: Apache-2.0
/**
 * Each mesh tool's usage line (docs/spec/scene3d.md, Phase 2: modelling): a refused edit
 * names it, and the 3D guide lists it. No code, so the guide reads it without `./mesh`.
 */
export const MESH_USAGE = {
  transform:
    '{ tool: "transform", params: { matrix?: number[16] } or { translate?: [x,y,z], rotate?: [x°,y°,z°], scale?: [x,y,z], pivot?: [x,y,z] }, selection }',
  extrude:
    '{ tool: "extrude", params: { distance: metres, individual?: boolean } with faces, or { distance } / { offset: [x,y,z] } with boundary edges or vertices, selection }',
  inset:
    '{ tool: "inset", params: { distance: metres > 0, individual?: boolean }, selection: faces }',
  bevel:
    '{ tool: "bevel", params: { width: metres > 0, segments?: 1-8 }, selection: edges (between two faces) or vertices (one segment) }',
  loopCut:
    '{ tool: "loopCut", params: { cuts?: 1-16, slide?: -1 < s < 1 }, selection: { mode: "edge", edges: [[a, b]] } }',
  merge:
    '{ tool: "merge", params: { at?: "center" | "last" | "distance", distance?: metres }, selection: vertices (the last is "last") }',
  delete: '{ tool: "delete", params: { what?: "vertex" | "edge" | "face" }, selection }',
  dissolve: '{ tool: "dissolve", params: { what?: "vertex" | "edge" | "face" }, selection }',
  fill: '{ tool: "fill", selection: a closed loop of boundary edges }',
  subdivide: '{ tool: "subdivide", selection: faces }',
  flip: '{ tool: "flip", selection: faces }',
  recalcNormals: '{ tool: "recalcNormals", selection: faces (or none for every part) }',
  shade: '{ tool: "shade", params: { smooth: boolean }, selection }',
} as const

export type MeshTool = keyof typeof MESH_USAGE
