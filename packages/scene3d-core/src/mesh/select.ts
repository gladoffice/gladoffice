// SPDX-License-Identifier: Apache-2.0
/**
 * The selection of edit mode as plain data (docs/spec/scene3d.md, Phase 2: modelling).
 * A selection holds the elements of its mode: vertex ids, edges as vertex pairs, or face
 * ids. The other modes' elements are derived: a vertex selection holds the edges and faces
 * whose vertices are all selected, and so on.
 */
import {
  edgeHalf,
  ekey,
  next,
  topology,
  unkey,
  vertexCount,
  type EditMesh,
  type Topology,
} from './mesh'

export type SelectMode = 'vertex' | 'edge' | 'face'

export interface MeshSelection {
  mode: SelectMode
  /** vertex mode: vertex ids; for Merge at last, the last one counts */
  verts?: number[]
  /** edge mode: edges as vertex pairs */
  edges?: [number, number][]
  /** face mode: face ids */
  faces?: number[]
}

const uniqueSorted = (a: Iterable<number>): number[] => [...new Set(a)].sort((x, y) => x - y)
const pairs = (keys: Iterable<number>): [number, number][] =>
  [...new Set(keys)].sort((a, b) => a - b).map(unkey)

/** the selected vertices, sorted */
export function selectedVerts(mesh: EditMesh, sel: MeshSelection): number[] {
  if (sel.mode === 'vertex') return uniqueSorted(sel.verts ?? [])
  if (sel.mode === 'edge') return uniqueSorted((sel.edges ?? []).flat())
  return uniqueSorted((sel.faces ?? []).flatMap((f) => mesh.faces[f]?.v ?? []))
}

/** the selected edges as sorted pairs */
export function selectedEdges(mesh: EditMesh, sel: MeshSelection): [number, number][] {
  // edges are taken as given (the tools check that each one exists)
  if (sel.mode === 'edge')
    return pairs((sel.edges ?? []).filter(([a, b]) => a !== b).map(([a, b]) => ekey(a, b)))
  const keys: number[] = []
  if (sel.mode === 'face') {
    for (const fi of sel.faces ?? []) {
      const f = mesh.faces[fi]
      if (f)
        for (let i = 0; i < f.v.length; i++) keys.push(ekey(f.v[i]!, f.v[(i + 1) % f.v.length]!))
    }
    return pairs(keys)
  }
  const on = new Set(sel.verts ?? [])
  for (const k of meshEdgeKeys(mesh)) {
    const [a, b] = unkey(k)
    if (on.has(a) && on.has(b)) keys.push(k)
  }
  return pairs(keys)
}

/** the selected faces, sorted */
export function selectedFaces(mesh: EditMesh, sel: MeshSelection): number[] {
  if (sel.mode === 'face')
    return uniqueSorted((sel.faces ?? []).filter((f) => f >= 0 && f < mesh.faces.length))
  const result: number[] = []
  if (sel.mode === 'vertex') {
    const on = new Set(sel.verts ?? [])
    mesh.faces.forEach((f, fi) => {
      if (f.v.every((v) => on.has(v))) result.push(fi)
    })
    return result
  }
  const on = new Set((sel.edges ?? []).map(([a, b]) => ekey(a, b)))
  mesh.faces.forEach((f, fi) => {
    if (f.v.every((v, i) => on.has(ekey(v, f.v[(i + 1) % f.v.length]!)))) result.push(fi)
  })
  return result
}

function meshEdgeKeys(mesh: EditMesh): number[] {
  const keys = new Set<number>()
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) keys.add(ekey(f.v[i]!, f.v[(i + 1) % f.v.length]!))
  return [...keys]
}

/** the same selection in another mode (vertex → edge and face: those with every vertex selected) */
export function convertSelection(
  mesh: EditMesh,
  sel: MeshSelection,
  mode: SelectMode,
): MeshSelection {
  if (mode === 'vertex') return { mode, verts: selectedVerts(mesh, sel) }
  if (mode === 'edge') return { mode, edges: selectedEdges(mesh, sel) }
  return { mode, faces: selectedFaces(mesh, sel) }
}

export function selectAll(mesh: EditMesh, mode: SelectMode): MeshSelection {
  if (mode === 'vertex')
    return { mode, verts: Array.from({ length: vertexCount(mesh) }, (_, i) => i) }
  if (mode === 'edge') return { mode, edges: pairs(meshEdgeKeys(mesh)) }
  return { mode, faces: mesh.faces.map((_, i) => i) }
}

export function selectNone(mode: SelectMode): MeshSelection {
  return mode === 'vertex'
    ? { mode, verts: [] }
    : mode === 'edge'
      ? { mode, edges: [] }
      : { mode, faces: [] }
}

/** Shift+click: adds the elements of `b` to `a`, or removes those already there (`toggle`) */
export function combineSelection(
  mesh: EditMesh,
  a: MeshSelection,
  b: MeshSelection,
  how: 'add' | 'toggle' | 'subtract',
): MeshSelection {
  const mode = a.mode
  const key = (s: MeshSelection): number[] =>
    mode === 'vertex'
      ? selectedVerts(mesh, s)
      : mode === 'edge'
        ? selectedEdges(mesh, s).map(([x, y]) => ekey(x, y))
        : selectedFaces(mesh, s)
  // keep the order of `a` and append `b` (Merge at last uses the last vertex)
  const ordered = (s: MeshSelection): number[] =>
    mode === 'vertex' && s.mode === 'vertex' ? (s.verts ?? []) : key(s)
  const left = ordered(a)
  const right = ordered(b.mode === mode ? b : convertSelection(mesh, b, mode))
  const r = new Set(right)
  let result: number[]
  if (how === 'subtract') result = left.filter((x) => !r.has(x))
  else if (how === 'add') result = [...left.filter((x) => !r.has(x)), ...right]
  else {
    const l = new Set(left)
    result = [...left.filter((x) => !r.has(x)), ...right.filter((x) => !l.has(x))]
  }
  if (mode === 'vertex') return { mode, verts: result }
  if (mode === 'edge') return { mode, edges: result.map(unkey) }
  return { mode, faces: result }
}

/** every element connected (through faces) to the selection */
export function selectLinked(mesh: EditMesh, sel: MeshSelection): MeshSelection {
  const n = vertexCount(mesh)
  const parent = new Int32Array(n).map((_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!
    return x
  }
  for (const f of mesh.faces)
    for (let i = 1; i < f.v.length; i++) parent[find(f.v[i]!)] = find(f.v[0]!)
  const roots = new Set(selectedVerts(mesh, sel).map(find))
  const verts: number[] = []
  for (let v = 0; v < n; v++) if (roots.has(find(v))) verts.push(v)
  return convertSelection(mesh, { mode: 'vertex', verts }, sel.mode)
}

/**
 * The edge loop through edge {a, b} (Alt+click): it continues straight through vertices
 * with four edges; along a boundary it follows the boundary.
 */
export function edgeLoop(
  mesh: EditMesh,
  a: number,
  b: number,
  t: Topology = topology(mesh),
): [number, number][] {
  const h0 = edgeHalf(t, a, b)
  if (h0 < 0) return []
  const keys = new Set<number>([ekey(a, b)])
  if (t.twin[h0]! < 0) {
    // a boundary edge: walk the boundary forwards
    let h = h0
    for (let guard = 0; guard < t.from.length; guard++) {
      const nb = nextBoundary(t, h)
      if (nb < 0 || keys.has(ekey(t.from[nb]!, t.to[nb]!))) break
      keys.add(ekey(t.from[nb]!, t.to[nb]!))
      h = nb
    }
    return pairs(keys)
  }
  // walk both ways through four-edge vertices
  for (const start of [h0, t.twin[h0]!]) {
    let h = start
    for (let guard = 0; guard < t.from.length; guard++) {
      const o = straightAhead(t, h)
      if (o < 0) break
      const k = ekey(t.from[o]!, t.to[o]!)
      if (keys.has(k)) break
      keys.add(k)
      h = o
    }
  }
  return pairs(keys)
}

/** the boundary half-edge after boundary half-edge `h` (around the hole), or -1 */
function nextBoundary(t: Topology, h: number): number {
  // rotate around to[h] through the faces until a half-edge without twin leaves it
  let o = next(t, h)
  for (let guard = 0; guard < 4096; guard++) {
    if (t.twin[o]! < 0) return o
    o = next(t, t.twin[o]!)
  }
  return -1
}

/** for half-edge u→v, the half-edge leaving v straight ahead when v has exactly four edges, or -1 */
function straightAhead(t: Topology, h: number): number {
  const o1 = next(t, h)
  const t1 = t.twin[o1]!
  if (t1 < 0) return -1
  const o2 = next(t, t1)
  const t2 = t.twin[o2]!
  if (t2 < 0) return -1
  const o3 = next(t, t2)
  const t3 = t.twin[o3]!
  if (t3 < 0) return -1
  // the fourth edge must lead back to h's own edge
  if (next(t, t3) !== t.twin[h]) return -1
  return o2
}

/** The edge ring through edge {a, b}: the opposite edges across quads, both ways. */
export function edgeRing(
  mesh: EditMesh,
  a: number,
  b: number,
  t: Topology = topology(mesh),
): [number, number][] {
  return ringWalk(t, mesh, a, b).edges.map(([x, y]) => (x < y ? [x, y] : [y, x]))
}

export interface Ring {
  /** the ring's edges in walking order, each as [side A vertex, side B vertex] */
  edges: [number, number][]
  /** the quads between them: `faces[i]` lies between `edges[i]` and `edges[i + 1]` (and the last wraps when closed) */
  faces: number[]
  closed: boolean
}

/** walks the ring of edge {a, b} across quads, keeping each edge's two sides apart */
export function ringWalk(t: Topology, mesh: EditMesh, a: number, b: number): Ring {
  const h0 = edgeHalf(t, a, b)
  if (h0 < 0) return { edges: [], faces: [], closed: false }
  const start = ekey(a, b)
  const isQuad = (h: number) => mesh.faces[t.face[h]!]!.v.length === 4
  const seen = new Set<number>([start])
  // forwards: h runs from side A to side B; in quad x→y→z→w the opposite is z→w, w on side A
  const fe: [number, number][] = []
  const ff: number[] = []
  let h = h0
  while (h >= 0 && isQuad(h)) {
    const o = next(t, next(t, h))
    const k = ekey(t.from[o]!, t.to[o]!)
    if (k === start) {
      ff.push(t.face[h]!)
      return { edges: [[t.from[h0]!, t.to[h0]!], ...fe], faces: ff, closed: true }
    }
    if (seen.has(k)) break
    seen.add(k)
    ff.push(t.face[h]!)
    fe.push([t.to[o]!, t.from[o]!])
    h = t.twin[o]!
  }
  // backwards: h runs from side B to side A; in quad y→x→p→q the opposite is p→q, p on side A
  const be: [number, number][] = []
  const bf: number[] = []
  h = t.twin[h0]!
  while (h >= 0 && isQuad(h)) {
    const o = next(t, next(t, h))
    const k = ekey(t.from[o]!, t.to[o]!)
    if (seen.has(k)) break
    seen.add(k)
    bf.push(t.face[h]!)
    be.push([t.from[o]!, t.to[o]!])
    h = t.twin[o]!
  }
  return {
    edges: [...be.reverse(), [t.from[h0]!, t.to[h0]!], ...fe],
    faces: [...bf.reverse(), ...ff],
    closed: false,
  }
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * Box select: `points` holds each vertex's projected x and y (the editor projects them;
 * NaN for a vertex that is hidden or behind the camera). Vertex mode takes the vertices in
 * the box, edge mode the edges with both ends in it, face mode the faces with every vertex
 * in it.
 */
export function boxSelect(
  mesh: EditMesh,
  points: ArrayLike<number>,
  rect: Rect,
  mode: SelectMode,
): MeshSelection {
  const x0 = Math.min(rect.x0, rect.x1)
  const x1 = Math.max(rect.x0, rect.x1)
  const y0 = Math.min(rect.y0, rect.y1)
  const y1 = Math.max(rect.y0, rect.y1)
  const verts: number[] = []
  for (let v = 0; v < vertexCount(mesh); v++) {
    const x = points[2 * v]!
    const y = points[2 * v + 1]!
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) verts.push(v)
  }
  return convertSelection(mesh, { mode: 'vertex', verts }, mode)
}
