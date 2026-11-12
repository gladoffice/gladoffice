// SPDX-License-Identifier: Apache-2.0
/**
 * The edit mesh (docs/spec/scene3d.md, Phase 2: modelling): polygons over shared vertices.
 * A half-edge view (`topology`) is built from it on demand: half-edge `h` is a face corner,
 * running from that corner's vertex to the next corner's vertex.
 */
import { cross, dot, length, normalize, sub, type Vec3 } from './vec'

/** a polygon: its vertices counter-clockwise seen from outside, one UV pair per corner, a material index */
export interface Face {
  v: number[]
  uv: number[] | null
  m: number
}

export interface EditMesh {
  /** x, y, z per vertex */
  positions: number[]
  faces: Face[]
  /** whether faces carry UVs (then every face has `uv` with two numbers per corner) */
  hasUv: boolean
  /** smooth normals on output (flat by default) */
  smooth: boolean
  /** write material groups on output even when every face has material 0 (the source had groups) */
  groups: boolean
}

export class MeshEditError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'MeshEditError'
  }
}

/** Edit mode opens meshes up to this many triangles, and no tool makes a larger one */
export const MESH_LIMITS = { triangles: 200_000 } as const

const BIG = 67108864 // 2^26: vertex ids stay below it, so keys stay exact
/** a key for the directed edge a→b */
export const dkey = (a: number, b: number): number => a * BIG + b
/** a key for the undirected edge {a, b} */
export const ekey = (a: number, b: number): number => (a < b ? a * BIG + b : b * BIG + a)
/** the two vertices of an undirected edge key, smaller first */
export const unkey = (k: number): [number, number] => [Math.floor(k / BIG), k % BIG]

export const vertexCount = (mesh: EditMesh): number => mesh.positions.length / 3

export function triangleCount(mesh: EditMesh): number {
  let n = 0
  for (const f of mesh.faces) n += f.v.length - 2
  return n
}

export function pos(mesh: EditMesh, i: number): Vec3 {
  const p = mesh.positions
  return [p[3 * i], p[3 * i + 1], p[3 * i + 2]]
}

export function setPos(mesh: EditMesh, i: number, v: Vec3): void {
  mesh.positions[3 * i] = v[0]
  mesh.positions[3 * i + 1] = v[1]
  mesh.positions[3 * i + 2] = v[2]
}

/** appends a vertex and returns its id */
export function addVertex(mesh: EditMesh, v: Vec3): number {
  mesh.positions.push(v[0], v[1], v[2])
  return mesh.positions.length / 3 - 1
}

export function cloneMesh(mesh: EditMesh): EditMesh {
  return {
    positions: mesh.positions.slice(),
    faces: mesh.faces.map((f) => ({ v: f.v.slice(), uv: f.uv ? f.uv.slice() : null, m: f.m })),
    hasUv: mesh.hasUv,
    smooth: mesh.smooth,
    groups: mesh.groups,
  }
}

/** reverses a face's winding in place (its first corner stays first) */
export function flipFace(f: Face): void {
  const n = f.v.length
  const v = [f.v[0]]
  for (let i = n - 1; i > 0; i--) v.push(f.v[i])
  if (f.uv) {
    const uv = [f.uv[0], f.uv[1]]
    for (let i = n - 1; i > 0; i--) uv.push(f.uv[2 * i], f.uv[2 * i + 1])
    f.uv = uv
  }
  f.v = v
}

/** Newell's vector of a polygon: its direction is the normal, its length twice the area */
export function newell(mesh: EditMesh, v: readonly number[]): Vec3 {
  const p = mesh.positions
  let x = 0
  let y = 0
  let z = 0
  for (let i = 0; i < v.length; i++) {
    const a = 3 * v[i]
    const b = 3 * v[(i + 1) % v.length]
    x += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2])
    y += (p[a + 2] - p[b + 2]) * (p[a] + p[b])
    z += (p[a] - p[b]) * (p[a + 1] + p[b + 1])
  }
  return [x, y, z]
}

export const faceNormal = (mesh: EditMesh, f: Face): Vec3 => normalize(newell(mesh, f.v))
export const faceArea = (mesh: EditMesh, f: Face): number => length(newell(mesh, f.v)) / 2

export function faceCentre(mesh: EditMesh, f: Face): Vec3 {
  const c: Vec3 = [0, 0, 0]
  for (const i of f.v) {
    c[0] += mesh.positions[3 * i]
    c[1] += mesh.positions[3 * i + 1]
    c[2] += mesh.positions[3 * i + 2]
  }
  return [c[0] / f.v.length, c[1] / f.v.length, c[2] / f.v.length]
}

/** the UV at corner `i` of a face, or `[0, 0]` */
export function cornerUv(f: Face, i: number): [number, number] {
  return f.uv ? [f.uv[2 * i], f.uv[2 * i + 1]] : [0, 0]
}

/**
 * The UV of a point in the plane of a face, from the face's own UVs (an affine map fitted
 * on its best-shaped corner triangle), so new vertices inside or on a face get matching UVs.
 */
export function uvAt(mesh: EditMesh, f: Face, point: Vec3): [number, number] {
  if (!f.uv) return [0, 0]
  const n = f.v.length
  let best = -1
  let bi = 0
  // the corner triangle (i - 1, i, i + 1) with the largest area
  for (let i = 0; i < n; i++) {
    const a = pos(mesh, f.v[(i + n - 1) % n])
    const b = pos(mesh, f.v[i])
    const c = pos(mesh, f.v[(i + 1) % n])
    const area = length(cross(sub(a, b), sub(c, b)))
    if (area > best) {
      best = area
      bi = i
    }
  }
  const ia = (bi + n - 1) % n
  const ic = (bi + 1) % n
  const a = pos(mesh, f.v[ia])
  const b = pos(mesh, f.v[bi])
  const c = pos(mesh, f.v[ic])
  const e1 = sub(a, b)
  const e2 = sub(c, b)
  const d = sub(point, b)
  const d11 = dot(e1, e1)
  const d12 = dot(e1, e2)
  const d22 = dot(e2, e2)
  const den = d11 * d22 - d12 * d12
  const ub = cornerUv(f, bi)
  if (Math.abs(den) < 1e-30) return ub
  const p1 = dot(d, e1)
  const p2 = dot(d, e2)
  const s = (d22 * p1 - d12 * p2) / den
  const t = (d11 * p2 - d12 * p1) / den
  const ua = cornerUv(f, ia)
  const uc = cornerUv(f, ic)
  return [
    ub[0] + s * (ua[0] - ub[0]) + t * (uc[0] - ub[0]),
    ub[1] + s * (ua[1] - ub[1]) + t * (uc[1] - ub[1]),
  ]
}

/** The half-edge view of a mesh. Half-edge `h` is corner `h - start[face]` of its face. */
export interface Topology {
  /** first half-edge of each face; `start[faces.length]` is the half-edge count */
  start: Int32Array
  face: Int32Array
  from: Int32Array
  to: Int32Array
  /** the opposite half-edge, or -1 on a boundary */
  twin: Int32Array
  /** one outgoing half-edge per vertex (one without a twin when the vertex is on a boundary), or -1 */
  out: Int32Array
  /** directed edge key → half-edge */
  index: Map<number, number>
  /** directed edges used twice (an invalid mesh) */
  duplicates: number
}

export function topology(mesh: EditMesh): Topology {
  const F = mesh.faces.length
  const start = new Int32Array(F + 1)
  for (let f = 0; f < F; f++) start[f + 1] = start[f] + mesh.faces[f].v.length
  const H = start[F]
  const face = new Int32Array(H)
  const from = new Int32Array(H)
  const to = new Int32Array(H)
  const twin = new Int32Array(H).fill(-1)
  const out = new Int32Array(vertexCount(mesh)).fill(-1)
  const index = new Map<number, number>()
  let duplicates = 0
  for (let f = 0; f < F; f++) {
    const v = mesh.faces[f].v
    for (let i = 0; i < v.length; i++) {
      const h = start[f] + i
      face[h] = f
      from[h] = v[i]
      to[h] = v[(i + 1) % v.length]
      const k = dkey(from[h], to[h])
      if (index.has(k)) duplicates++
      else index.set(k, h)
    }
  }
  for (let h = 0; h < H; h++) {
    const t = index.get(dkey(to[h], from[h]))
    if (t !== undefined) twin[h] = t
    const v = from[h]
    if (v < out.length && (out[v] < 0 || twin[h] < 0)) out[v] = h
  }
  return { start, face, from, to, twin, out, index, duplicates }
}

export function next(t: Topology, h: number): number {
  const f = t.face[h]
  return h + 1 < t.start[f + 1] ? h + 1 : t.start[f]
}

export function prev(t: Topology, h: number): number {
  const f = t.face[h]
  return h > t.start[f] ? h - 1 : t.start[f + 1] - 1
}

/** the half-edge a→b, or -1 */
export const halfEdge = (t: Topology, a: number, b: number): number => t.index.get(dkey(a, b)) ?? -1

/** a half-edge of the edge {a, b} (a→b when it exists), or -1 */
export function edgeHalf(t: Topology, a: number, b: number): number {
  const h = halfEdge(t, a, b)
  return h >= 0 ? h : halfEdge(t, b, a)
}

/** The outgoing half-edges of every vertex: those of `v` are `list[offset[v]]` to `list[offset[v + 1] - 1]`. */
export interface Stars {
  offset: Int32Array
  list: Int32Array
}

export function stars(t: Topology, vertices: number): Stars {
  const offset = new Int32Array(vertices + 1)
  for (let h = 0; h < t.from.length; h++) offset[t.from[h] + 1]++
  for (let v = 0; v < vertices; v++) offset[v + 1] += offset[v]
  const fill = offset.slice(0, vertices)
  const list = new Int32Array(t.from.length)
  for (let h = 0; h < t.from.length; h++) list[fill[t.from[h]]++] = h
  return { offset, list }
}

/** the outgoing half-edges of vertex `v` */
export function outgoing(s: Stars, v: number): Int32Array {
  return s.list.subarray(s.offset[v], s.offset[v + 1])
}

/** the undirected edges of a mesh as keys, in order of first use */
export function edgeKeys(mesh: EditMesh): number[] {
  const seen = new Set<number>()
  const result: number[] = []
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) {
      const k = ekey(f.v[i], f.v[(i + 1) % f.v.length])
      if (!seen.has(k)) {
        seen.add(k)
        result.push(k)
      }
    }
  return result
}

/**
 * Removes vertices no face uses and renumbers the rest in their old order. Returns the
 * old → new map (-1 for a removed vertex). Changes `mesh` in place.
 */
export function compact(mesh: EditMesh): Int32Array {
  const n = vertexCount(mesh)
  const used = new Uint8Array(n)
  for (const f of mesh.faces) for (const i of f.v) used[i] = 1
  const map = new Int32Array(n).fill(-1)
  const positions: number[] = []
  let k = 0
  for (let i = 0; i < n; i++)
    if (used[i]) {
      map[i] = k++
      positions.push(mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2])
    }
  if (k !== n) {
    mesh.positions = positions
    for (const f of mesh.faces) f.v = f.v.map((i) => map[i])
  }
  return map
}

/** Faces smaller than this area (square metres) count as degenerate. */
export const MIN_AREA = 1e-12

/**
 * Checks the mesh: finite positions, faces of at least three distinct vertices in range,
 * UVs matching the corners, each directed edge used once (so each edge has at most two
 * faces, with opposite directions: consistent normals), no unused vertex, no degenerate
 * face. Returns the problems found (empty when valid).
 */
export function validate(mesh: EditMesh): string[] {
  const problems: string[] = []
  const n = vertexCount(mesh)
  if (!Number.isInteger(n)) problems.push('positions are not x, y, z triples')
  for (let i = 0; i < mesh.positions.length; i++)
    if (!Number.isFinite(mesh.positions[i])) {
      problems.push(`position ${Math.floor(i / 3)} is not finite`)
      break
    }
  const used = new Uint8Array(n)
  const directed = new Set<number>()
  for (let fi = 0; fi < mesh.faces.length; fi++) {
    const f = mesh.faces[fi]
    if (f.v.length < 3) {
      problems.push(`face ${fi} has fewer than three vertices`)
      continue
    }
    if (new Set(f.v).size !== f.v.length) problems.push(`face ${fi} repeats a vertex`)
    if (mesh.hasUv ? !f.uv || f.uv.length !== 2 * f.v.length : f.uv !== null)
      problems.push(`face ${fi} has UVs that do not match its corners`)
    let inRange = true
    for (const i of f.v)
      if (!Number.isInteger(i) || i < 0 || i >= n) inRange = false
      else used[i] = 1
    if (!inRange) {
      problems.push(`face ${fi} has a vertex out of range`)
      continue
    }
    for (let i = 0; i < f.v.length; i++) {
      const k = dkey(f.v[i], f.v[(i + 1) % f.v.length])
      if (directed.has(k))
        problems.push(`edge ${f.v[i]}-${f.v[(i + 1) % f.v.length]} is used twice in one direction`)
      directed.add(k)
    }
    if (faceArea(mesh, f) < MIN_AREA) problems.push(`face ${fi} is degenerate`)
  }
  for (let i = 0; i < n; i++)
    if (!used[i]) {
      problems.push(`vertex ${i} is not used by a face`)
      break
    }
  return problems
}

/** throws a `MeshEditError` naming the first problem when the mesh is not valid */
export function assertValid(mesh: EditMesh, what = 'the edit'): void {
  const problems = validate(mesh)
  if (problems.length)
    throw new MeshEditError('invalid', `${what} would leave an invalid mesh: ${problems[0]}`)
}

/** whether every edge has two faces */
export function isClosed(mesh: EditMesh): boolean {
  const directed = new Set<number>()
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) directed.add(dkey(f.v[i], f.v[(i + 1) % f.v.length]))
  for (const k of directed) {
    const a = Math.floor(k / BIG)
    const b = k % BIG
    if (!directed.has(dkey(b, a))) return false
  }
  return true
}

export interface MeshDescription {
  vertices: number
  edges: number
  faces: number
  triangles: number
  /** faces by corner count: `{ 3: 12, 4: 6 }` */
  sides: Record<number, number>
  bounds: { min: Vec3; max: Vec3 } | null
  closed: boolean
  boundaryEdges: number
  /** V − E + F */
  euler: number
  materials: number[]
  smooth: boolean
}

/** counts, bounds and whether the mesh is closed: a plain summary for the AI and the editor */
export function describeMesh(mesh: EditMesh): MeshDescription {
  const directed = new Set<number>()
  const sides: Record<number, number> = {}
  const materials = new Set<number>()
  for (const f of mesh.faces) {
    sides[f.v.length] = (sides[f.v.length] ?? 0) + 1
    materials.add(f.m)
    for (let i = 0; i < f.v.length; i++) directed.add(dkey(f.v[i], f.v[(i + 1) % f.v.length]))
  }
  let edges = 0
  let boundaryEdges = 0
  for (const k of directed) {
    const a = Math.floor(k / BIG)
    const b = k % BIG
    if (directed.has(dkey(b, a))) {
      if (a < b) edges++
    } else {
      edges++
      boundaryEdges++
    }
  }
  const n = vertexCount(mesh)
  let bounds: MeshDescription['bounds'] = null
  if (n > 0) {
    const min: Vec3 = [Infinity, Infinity, Infinity]
    const max: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 3; c++) {
        const x = mesh.positions[3 * i + c]
        if (x < min[c]) min[c] = x
        if (x > max[c]) max[c] = x
      }
    bounds = { min, max }
  }
  return {
    vertices: n,
    edges,
    faces: mesh.faces.length,
    triangles: triangleCount(mesh),
    sides,
    bounds,
    closed: boundaryEdges === 0 && mesh.faces.length > 0,
    boundaryEdges,
    euler: n - edges + mesh.faces.length,
    materials: [...materials].sort((a, b) => a - b),
    smooth: mesh.smooth,
  }
}

/** throws when a mesh has more triangles than edit mode takes */
export function checkLimit(triangles: number): void {
  if (triangles > MESH_LIMITS.triangles)
    throw new MeshEditError(
      'limit',
      `the mesh has ${triangles} triangles; edit mode takes meshes up to ${MESH_LIMITS.triangles}`,
    )
}
