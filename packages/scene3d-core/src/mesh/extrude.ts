// SPDX-License-Identifier: Apache-2.0
/** Extrude (faces, edges, vertices) and inset (faces). */
import {
  MeshEditError,
  addVertex,
  cloneMesh,
  cornerUv,
  halfEdge,
  flipFace,
  newell,
  pos,
  setPos,
  topology,
  uvAt,
  type EditMesh,
  type Face,
  type Topology,
} from './mesh'
import { selectedEdges, selectedFaces, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'
import { add, cross, dot, normalize, scale, sub, type Vec3 } from './vec'

/** per face: the region it belongs to, or -1. Regions are edge-connected selected faces, or one per face. */
function regions(mesh: EditMesh, t: Topology, faces: number[], individual: boolean): Int32Array {
  const region = new Int32Array(mesh.faces.length).fill(-1)
  if (individual) {
    faces.forEach((f, i) => (region[f] = i))
    return region
  }
  const selected = new Uint8Array(mesh.faces.length)
  for (const f of faces) selected[f] = 1
  let r = 0
  for (const s of faces) {
    if (region[s]! >= 0) continue
    region[s] = r
    const stack = [s]
    while (stack.length) {
      const f = stack.pop()!
      for (let h = t.start[f]!; h < t.start[f + 1]!; h++) {
        const tw = t.twin[h]!
        if (tw < 0) continue
        const g = t.face[tw]!
        if (selected[g] && region[g]! < 0) {
          region[g] = r
          stack.push(g)
        }
      }
    }
    r++
  }
  return region
}

interface Split {
  /** (region, old vertex) → new vertex */
  copy: Map<number, number>
  /** the region-boundary half-edges (of the old topology) */
  boundary: number[]
  /** the side face made for each boundary half-edge */
  sides: number[]
  /** the faces as they were before the split */
  before: Face[]
}

/**
 * Detaches regions from the rest: each region gets its own copies of the vertices on its
 * boundary (of all its vertices when `copyAll` says so for that region), and a side quad
 * joins each boundary edge to its copy. Changes `mesh` in place; positions of copies start
 * equal to the originals.
 */
function splitRegions(
  mesh: EditMesh,
  t: Topology,
  region: Int32Array,
  copyAll: (r: number) => boolean,
): Split {
  const before = mesh.faces.map((f) => ({ v: f.v.slice(), uv: f.uv ? f.uv.slice() : null, m: f.m }))
  const V = mesh.positions.length / 3
  const copy = new Map<number, number>()
  const need = (r: number, v: number) => {
    const k = r * V + v
    if (!copy.has(k)) copy.set(k, addVertex(mesh, pos(mesh, v)))
  }
  const boundary: number[] = []
  for (let f = 0; f < mesh.faces.length; f++) {
    const r = region[f]!
    if (r < 0) continue
    for (let h = t.start[f]!; h < t.start[f + 1]!; h++) {
      const tw = t.twin[h]!
      if (tw < 0 || region[t.face[tw]!] !== r) {
        boundary.push(h)
        need(r, t.from[h]!)
        need(r, t.to[h]!)
      }
    }
    if (copyAll(r)) for (const v of mesh.faces[f]!.v) need(r, v)
  }
  for (let f = 0; f < mesh.faces.length; f++) {
    const r = region[f]!
    if (r >= 0) mesh.faces[f]!.v = mesh.faces[f]!.v.map((v) => copy.get(r * V + v) ?? v)
  }
  const sides: number[] = []
  for (const h of boundary) {
    const f = t.face[h]!
    const r = region[f]!
    const a = t.from[h]!
    const b = t.to[h]!
    sides.push(mesh.faces.length)
    mesh.faces.push({
      v: [a, b, copy.get(r * V + b)!, copy.get(r * V + a)!],
      uv: null,
      m: mesh.faces[f]!.m,
    })
  }
  return { copy, boundary, sides, before }
}

/** side faces' UVs: the outer corners from the face before, the inner ones from the face now */
function sideUvs(mesh: EditMesh, t: Topology, split: Split): void {
  if (!mesh.hasUv) return
  split.boundary.forEach((h, i) => {
    const f = t.face[h]!
    const k = h - t.start[f]!
    const n = mesh.faces[f]!.v.length
    const before = split.before[f]!
    const now = mesh.faces[f]!
    const a = cornerUv(before, k)
    const b = cornerUv(before, (k + 1) % n)
    const b2 = cornerUv(now, (k + 1) % n)
    const a2 = cornerUv(now, k)
    mesh.faces[split.sides[i]!]!.uv = [...a, ...b, ...b2, ...a2]
  })
}

export interface ExtrudeParams {
  /** metres along the normal (faces), or along the faces' normal at the edges (edges, vertices) */
  distance?: number
  /** edges and vertices: the offset as a vector instead of `distance` */
  offset?: Vec3
  /** faces: each face along its own normal instead of each connected region along its mean normal */
  individual?: boolean
}

/**
 * Extrude. Faces: each edge-connected region of selected faces (or each face, with
 * `individual`) is lifted along its area-weighted mean normal, with a side quad on every
 * boundary edge; a region whose every boundary edge is open (a loose sheet) keeps a reversed
 * copy of itself as a bottom, so a lone face becomes a closed box; a region with no boundary
 * (all of a closed part) moves along its vertex normals. Edges and vertices: boundary edges
 * (in vertex mode, boundary edges between selected vertices) get a new edge offset from
 * them, joined by a quad.
 */
export function extrude(mesh: EditMesh, sel: MeshSelection, p: ExtrudeParams): ToolResult {
  if (sel.mode !== 'face') return extrudeEdges(mesh, sel, p)
  const distance = p.distance ?? 0
  if (!Number.isFinite(distance) || Math.abs(distance) < 1e-6)
    throw new MeshEditError('params', 'distance must be a number other than 0')
  const out = cloneMesh(mesh)
  const faces = selectedFaces(out, sel)
  if (!faces.length) throw new MeshEditError('selection', 'no face is selected')
  const t = topology(out)
  const region = regions(out, t, faces, !!p.individual)
  const count = Math.max(...faces.map((f) => region[f]!)) + 1
  // what each region has: open boundary edges only, any boundary at all
  const loose = new Array<boolean>(count).fill(true)
  const bounded = new Array<boolean>(count).fill(false)
  for (const f of faces)
    for (let h = t.start[f]!; h < t.start[f + 1]!; h++) {
      const tw = t.twin[h]!
      if (tw >= 0 && region[t.face[tw]!] === region[f]) continue
      bounded[region[f]!] = true
      if (tw >= 0) loose[region[f]!] = false
    }
  const sheet = (r: number) => loose[r]! && bounded[r]!
  const split = splitRegions(out, t, region, sheet)
  sideUvs(out, t, split)
  // a loose sheet keeps its old faces, reversed, as a bottom
  const bottoms: number[] = []
  for (const f of faces)
    if (sheet(region[f]!)) {
      const b = split.before[f]!
      const copy = { v: b.v.slice(), uv: b.uv ? b.uv.slice() : null, m: b.m }
      flipFace(copy)
      bottoms.push(out.faces.length)
      out.faces.push(copy)
    }
  // directions
  const normal: Vec3[] = Array.from({ length: count }, () => [0, 0, 0])
  for (const f of faces) {
    const n = newell(out, out.faces[f]!.v)
    normal[region[f]!] = add(normal[region[f]!]!, n)
  }
  const vertexNormal = new Map<number, Vec3>()
  for (const f of faces) {
    const n = normalize(newell(out, out.faces[f]!.v))
    for (const v of out.faces[f]!.v) vertexNormal.set(v, add(vertexNormal.get(v) ?? [0, 0, 0], n))
  }
  const moved = new Set<number>()
  for (const f of faces) {
    const r = region[f]!
    const rn = normalize(normal[r]!)
    const closed = !bounded[r] || Math.hypot(...rn) === 0
    for (const v of out.faces[f]!.v) {
      if (moved.has(v)) continue
      moved.add(v)
      const dir = closed ? normalize(vertexNormal.get(v)!) : rn
      setPos(out, v, add(pos(out, v), scale(dir, distance)))
    }
  }
  return finish(out, { mode: 'face', faces }, 'the extrusion')
}

function extrudeEdges(mesh: EditMesh, sel: MeshSelection, p: ExtrudeParams): ToolResult {
  const out = cloneMesh(mesh)
  const t = topology(out)
  const boundary: number[] = []
  for (const [a, b] of selectedEdges(out, sel)) {
    const ab = halfEdge(t, a, b)
    const ba = halfEdge(t, b, a)
    if (ab >= 0 && ba < 0) boundary.push(ab)
    else if (ba >= 0 && ab < 0) boundary.push(ba)
  }
  if (!boundary.length)
    throw new MeshEditError(
      'selection',
      'extrude needs boundary edges here (an inner edge would get a third face, a lone vertex a loose edge)',
    )
  const offset = p.offset
  const distance = p.distance ?? 0
  if (
    offset
      ? !offset.every(Number.isFinite) || Math.hypot(...offset) < 1e-6
      : !Number.isFinite(distance) || Math.abs(distance) < 1e-6
  )
    throw new MeshEditError('params', 'give a distance other than 0, or an offset vector')
  // the faces' normal at each vertex of the edges
  const vertexNormal = new Map<number, Vec3>()
  for (const h of boundary) {
    const n = normalize(newell(out, out.faces[t.face[h]!]!.v))
    for (const v of [t.from[h]!, t.to[h]!])
      vertexNormal.set(v, add(vertexNormal.get(v) ?? [0, 0, 0], n))
  }
  const copy = new Map<number, number>()
  const dup = (v: number) => {
    let c = copy.get(v)
    if (c === undefined) {
      const d = offset ?? scale(normalize(vertexNormal.get(v)!), distance)
      c = addVertex(out, add(pos(out, v), d))
      copy.set(v, c)
    }
    return c
  }
  const edges: [number, number][] = []
  for (const h of boundary) {
    const a = t.from[h]!
    const b = t.to[h]!
    const f = out.faces[t.face[h]!]!
    const k = h - t.start[t.face[h]!]!
    const ua = cornerUv(f, k)
    const ub = cornerUv(f, (k + 1) % f.v.length)
    const a2 = dup(a)
    const b2 = dup(b)
    out.faces.push({
      v: [b, a, a2, b2],
      uv: out.hasUv ? [...ub, ...ua, ...ua, ...ub] : null,
      m: f.m,
    })
    edges.push([a2, b2])
  }
  return finish(out, { mode: 'edge', edges }, 'the extrusion')
}

export interface InsetParams {
  /** metres inward */
  distance: number
  /** each face on its own instead of each connected region */
  individual?: boolean
}

/**
 * Inset: the boundary of each edge-connected region of selected faces (or of each face)
 * moves inward along the surface by `distance`, and a ring of quads joins it to the old
 * boundary. The inner faces stay selected.
 */
export function inset(mesh: EditMesh, sel: MeshSelection, p: InsetParams): ToolResult {
  const distance = p.distance
  if (!Number.isFinite(distance) || distance <= 0)
    throw new MeshEditError('params', 'distance must be more than 0')
  const out = cloneMesh(mesh)
  const faces = selectedFaces(out, sel)
  if (!faces.length) throw new MeshEditError('selection', 'no face is selected')
  const t = topology(out)
  const region = regions(out, t, faces, !!p.individual)
  const split = splitRegions(out, t, region, () => false)
  const V = mesh.positions.length / 3
  // per (region, vertex): the boundary edge that arrives and the one that leaves
  const into = new Map<number, number>()
  const from = new Map<number, number>()
  for (const h of split.boundary) {
    const r = region[t.face[h]!]!
    if (!into.has(r * V + t.to[h]!)) into.set(r * V + t.to[h]!, h)
    if (!from.has(r * V + t.from[h]!)) from.set(r * V + t.from[h]!, h)
  }
  const faceNormals = new Map<number, Vec3>()
  const fn = (f: number) => {
    let n = faceNormals.get(f)
    if (!n) faceNormals.set(f, (n = normalize(newell(mesh, mesh.faces[f]!.v))))
    return n
  }
  for (const [k, c] of split.copy) {
    const hin = into.get(k)
    const hout = from.get(k)
    if (hin === undefined || hout === undefined) continue
    const v = t.to[hin]!
    const p0 = pos(mesh, v)
    const n = normalize(add(fn(t.face[hin]!), fn(t.face[hout]!)))
    const i0 = normalize(cross(n, normalize(sub(p0, pos(mesh, t.from[hin]!)))))
    const i1 = normalize(cross(n, normalize(sub(pos(mesh, t.to[hout]!), p0))))
    const den = Math.max(0.05, 1 + dot(i0, i1))
    setPos(out, c, add(p0, scale(add(i0, i1), distance / den)))
  }
  // inner corners get UVs from the face they lie in
  if (out.hasUv)
    for (const f of faces) {
      const face = out.faces[f]!
      const before = split.before[f]!
      face.v.forEach((v, i) => {
        if (v !== before.v[i]) {
          const uv = uvAt(mesh, before, pos(out, v))
          face.uv![2 * i] = uv[0]
          face.uv![2 * i + 1] = uv[1]
        }
      })
    }
  sideUvs(out, t, split)
  return finish(out, { mode: 'face', faces }, 'the inset')
}
