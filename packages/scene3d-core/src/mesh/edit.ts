// SPDX-License-Identifier: Apache-2.0
/**
 * The `mesh` operation's payload (docs/spec/scene3d.md, Phase 2: modelling): a tool, its
 * parameters and the selection it acted on, as plain JSON. Indices refer to the edit mesh
 * that `fromGeometry` reads from the node's present geometry (see the spec for the order).
 */
import type { BufferGeometry } from 'three'
import { bevel } from './bevel'
import { fromGeometry, toGeometry } from './convert'
import { extrude, inset } from './extrude'
import { loopCut } from './loopcut'
import { merge } from './merge'
import {
  MeshEditError,
  describeMesh,
  vertexCount,
  type EditMesh,
  type MeshDescription,
} from './mesh'
import type { MeshSelection } from './select'
import { recalcNormals, shade, subdivide, flip } from './subdivide'
import type { ToolResult } from './tool'
import { deleteElements, dissolve, fill } from './topo'
import { transform } from './transform'

export type MeshTool =
  | 'transform'
  | 'extrude'
  | 'inset'
  | 'bevel'
  | 'loopCut'
  | 'merge'
  | 'delete'
  | 'dissolve'
  | 'fill'
  | 'subdivide'
  | 'flip'
  | 'recalcNormals'
  | 'shade'

export interface MeshEdit {
  tool: MeshTool
  params?: Record<string, unknown>
  selection: MeshSelection
}

type Run = (mesh: EditMesh, sel: MeshSelection, params: never) => ToolResult

/** each tool, and its usage for error messages (the AI reads them) */
export const MESH_TOOLS: Record<MeshTool, { run: Run; usage: string }> = {
  transform: {
    run: transform,
    usage:
      '{ tool: "transform", params: { matrix?: number[16] } or { translate?: [x,y,z], rotate?: [x°,y°,z°], scale?: [x,y,z], pivot?: [x,y,z] }, selection }',
  },
  extrude: {
    run: extrude,
    usage:
      '{ tool: "extrude", params: { distance: metres, individual?: boolean } with faces, or { distance } / { offset: [x,y,z] } with boundary edges or vertices, selection }',
  },
  inset: {
    run: inset,
    usage:
      '{ tool: "inset", params: { distance: metres > 0, individual?: boolean }, selection: faces }',
  },
  bevel: {
    run: bevel,
    usage:
      '{ tool: "bevel", params: { width: metres > 0, segments?: 1-8 }, selection: edges (between two faces) or vertices (one segment) }',
  },
  loopCut: {
    run: loopCut,
    usage:
      '{ tool: "loopCut", params: { cuts?: 1-16, slide?: -1 < s < 1 }, selection: { mode: "edge", edges: [[a, b]] } }',
  },
  merge: {
    run: merge,
    usage:
      '{ tool: "merge", params: { at?: "center" | "last" | "distance", distance?: metres }, selection: vertices (the last is "last") }',
  },
  delete: {
    run: deleteElements,
    usage: '{ tool: "delete", params: { what?: "vertex" | "edge" | "face" }, selection }',
  },
  dissolve: {
    run: dissolve,
    usage: '{ tool: "dissolve", params: { what?: "vertex" | "edge" | "face" }, selection }',
  },
  fill: { run: fill, usage: '{ tool: "fill", selection: a closed loop of boundary edges }' },
  subdivide: { run: subdivide, usage: '{ tool: "subdivide", selection: faces }' },
  flip: { run: flip, usage: '{ tool: "flip", selection: faces }' },
  recalcNormals: {
    run: recalcNormals,
    usage: '{ tool: "recalcNormals", selection: faces (or none for every part) }',
  },
  shade: { run: shade, usage: '{ tool: "shade", params: { smooth: boolean }, selection }' },
}

/** An edit that cannot run: the reason and the tool's usage. */
export class MeshEditRejected extends MeshEditError {
  constructor(
    code: string,
    reason: string,
    readonly usage: string,
  ) {
    super(code, reason)
    this.name = 'MeshEditRejected'
  }
}

const isIndex = (x: unknown, below: number) =>
  Number.isInteger(x) && (x as number) >= 0 && (x as number) < below

/** checks an edit's shape and indices against a mesh; throws `MeshEditRejected` */
export function checkEdit(mesh: EditMesh, edit: unknown): MeshEdit {
  const e = edit as Partial<MeshEdit> | null
  const tools = Object.keys(MESH_TOOLS).join(', ')
  if (!e || typeof e !== 'object' || typeof e.tool !== 'string' || !(e.tool in MESH_TOOLS))
    throw new MeshEditRejected(
      'tool',
      `tool must be one of ${tools}`,
      '{ tool, params?, selection }',
    )
  const usage = MESH_TOOLS[e.tool].usage
  const reject = (reason: string) => new MeshEditRejected('edit', reason, usage)
  if (
    e.params !== undefined &&
    (typeof e.params !== 'object' || e.params === null || Array.isArray(e.params))
  )
    throw reject('params must be an object')
  const s = e.selection
  if (!s || typeof s !== 'object' || !['vertex', 'edge', 'face'].includes(s.mode))
    throw reject('selection must be { mode: "vertex" | "edge" | "face", verts | edges | faces }')
  const V = vertexCount(mesh)
  if (s.verts !== undefined && (!Array.isArray(s.verts) || !s.verts.every((v) => isIndex(v, V))))
    throw reject(`selection.verts must be vertex numbers below ${V}`)
  if (
    s.edges !== undefined &&
    (!Array.isArray(s.edges) ||
      !s.edges.every(
        (x) => Array.isArray(x) && x.length === 2 && isIndex(x[0], V) && isIndex(x[1], V),
      ))
  )
    throw reject(`selection.edges must be [a, b] pairs of vertex numbers below ${V}`)
  if (
    s.faces !== undefined &&
    (!Array.isArray(s.faces) || !s.faces.every((f) => isIndex(f, mesh.faces.length)))
  )
    throw reject(`selection.faces must be face numbers below ${mesh.faces.length}`)
  return { tool: e.tool, params: e.params ?? {}, selection: s }
}

/** runs one edit on an edit mesh (the editor keeps its mesh between edits) */
export function runEdit(mesh: EditMesh, edit: unknown): ToolResult {
  const e = checkEdit(mesh, edit)
  try {
    return MESH_TOOLS[e.tool].run(mesh, e.selection, e.params as never)
  } catch (error) {
    if (error instanceof MeshEditError && !(error instanceof MeshEditRejected))
      throw new MeshEditRejected(error.code, error.message, MESH_TOOLS[e.tool].usage)
    throw error
  }
}

export interface MeshEditResult extends ToolResult {
  /** the new geometry; the one passed in is not changed (undo keeps it) */
  geometry: BufferGeometry
}

/**
 * Applies a `mesh` operation's edit to a geometry: reads the edit mesh, runs the tool,
 * writes a new geometry. The geometry passed in is left as it is, so the document's undo
 * can put it back. Throws `MeshEditRejected` (with `code`, the reason and the usage).
 */
export function applyMeshEdit(geometry: BufferGeometry, edit: unknown): MeshEditResult {
  const mesh = fromGeometry(geometry)
  const result = runEdit(mesh, edit)
  return { ...result, geometry: toGeometry(result.mesh) }
}

/** the summary of a geometry's edit mesh, for the AI */
export function describeGeometry(geometry: BufferGeometry): MeshDescription {
  return describeMesh(fromGeometry(geometry))
}
