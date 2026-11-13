// SPDX-License-Identifier: Apache-2.0
/** Delete, dissolve and fill. */
import {
  MeshEditError,
  cloneMesh,
  cornerUv,
  halfEdge,
  ekey,
  next,
  pos,
  topology,
  unkey,
  type EditMesh,
  type Face,
  type Topology,
} from './mesh'
import {
  selectedEdges,
  selectedFaces,
  selectedVerts,
  type MeshSelection,
  type SelectMode,
} from './select'
import { finish, type ToolResult } from './tool'
import { cross, dot, length, normalize, sub } from './vec'

export interface DeleteParams {
  /** what to delete: vertices (and their faces), edges (and their faces) or faces; default the selection's mode */
  what?: SelectMode
}

/** Delete: removes the faces that use a selected vertex, a selected edge, or the selected faces. */
export function deleteElements(mesh: EditMesh, sel: MeshSelection, p: DeleteParams): ToolResult {
  const what = p.what ?? sel.mode
  const out = cloneMesh(mesh)
  let gone: (f: Face, i: number) => boolean
  if (what === 'vertex') {
    const v = new Set(selectedVerts(mesh, sel))
    gone = (f) => f.v.some((x) => v.has(x))
  } else if (what === 'edge') {
    const e = new Set(selectedEdges(mesh, sel).map(([a, b]) => ekey(a, b)))
    gone = (f) => f.v.some((x, i) => e.has(ekey(x, f.v[(i + 1) % f.v.length]!)))
  } else if (what === 'face') {
    const s = new Set(selectedFaces(mesh, sel))
    gone = (_, i) => s.has(i)
  } else throw new MeshEditError('params', 'what must be vertex, edge or face')
  const before = out.faces.length
  out.faces = out.faces.filter((f, i) => !gone(f, i))
  if (out.faces.length === before)
    throw new MeshEditError('selection', 'nothing to delete is selected')
  return finish(out, { mode: sel.mode, verts: [], edges: [], faces: [] }, 'the deletion')
}

/**
 * Joins each group of faces into one polygon whose outline is the group's half-edges that
 * are not `inner`. A group whose outline is not one simple loop stays as it was. Vertices
 * in `drop` are left out of the outline. Returns the new face list and, per old face, its
 * new index (or -1).
 */
function joinGroups(
  mesh: EditMesh,
  t: Topology,
  group: Int32Array,
  inner: (h: number) => boolean,
  drop: Set<number>,
): { faces: Face[]; index: Int32Array; joined: number[] } {
  const members = new Map<number, number[]>()
  group.forEach((g, f) => {
    if (g < 0) return
    const list = members.get(g)
    if (list) list.push(f)
    else members.set(g, [f])
  })
  const replace = new Map<number, Face>()
  const remove = new Set<number>()
  for (const list of members.values()) {
    if (list.length < 2 && !list.some((f) => mesh.faces[f]!.v.some((v) => drop.has(v)))) continue
    const after = new Map<number, number>()
    let ok = true
    let count = 0
    for (const f of list)
      for (let h = t.start[f]!; h < t.start[f + 1]!; h++) {
        if (inner(h)) continue
        if (after.has(t.from[h]!)) ok = false
        after.set(t.from[h]!, h)
        count++
      }
    if (!ok || !count) continue
    const first = after.values().next().value!
    const loop: number[] = []
    let h = first
    do {
      loop.push(h)
      h = after.get(t.to[h]!) ?? -1
    } while (h >= 0 && h !== first && loop.length <= count)
    if (h !== first || loop.length !== count) continue
    const kept = loop.filter((x) => !drop.has(t.from[x]!))
    if (kept.length < 3) continue
    const face: Face = {
      v: kept.map((x) => t.from[x]!),
      uv: mesh.hasUv
        ? kept.flatMap((x) => cornerUv(mesh.faces[t.face[x]!]!, x - t.start[t.face[x]!]!))
        : null,
      m: mesh.faces[list[0]!]!.m,
    }
    replace.set(list[0]!, face)
    for (const f of list.slice(1)) remove.add(f)
  }
  const faces: Face[] = []
  const index = new Int32Array(mesh.faces.length).fill(-1)
  const joined: number[] = []
  mesh.faces.forEach((f, i) => {
    if (remove.has(i)) return
    index[i] = faces.length
    if (replace.has(i)) joined.push(faces.length)
    faces.push(replace.get(i) ?? { v: f.v.slice(), uv: f.uv ? f.uv.slice() : null, m: f.m })
  })
  return { faces, index, joined }
}

export interface DissolveParams {
  /** default the selection's mode */
  what?: SelectMode
}

/**
 * Dissolve keeps the surface: selected faces join into one polygon per connected group;
 * a selected edge between two faces goes and its faces join (a vertex left with two
 * straight edges goes too); a selected vertex goes and its faces join (a vertex with two
 * edges just leaves its two faces). A group whose outline would not be one simple loop is
 * left as it is.
 */
export function dissolve(mesh: EditMesh, sel: MeshSelection, p: DissolveParams): ToolResult {
  const what = p.what ?? sel.mode
  const out = cloneMesh(mesh)
  const t = topology(out)
  const F = out.faces.length
  const parent = Int32Array.from({ length: F }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!
    return x
  }
  const join = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  const group = new Int32Array(F).fill(-1)
  const setGroups = (faces: Iterable<number>) => {
    for (const f of faces) group[f] = find(f)
  }

  if (what === 'face') {
    const faces = selectedFaces(out, sel)
    const on = new Set(faces)
    for (const f of faces)
      for (let h = t.start[f]!; h < t.start[f + 1]!; h++) {
        const tw = t.twin[h]!
        if (tw >= 0 && on.has(t.face[tw]!)) join(f, t.face[tw]!)
      }
    setGroups(faces)
    const r = joinGroups(
      out,
      t,
      group,
      (h) => t.twin[h]! >= 0 && group[t.face[t.twin[h]!]!] === group[t.face[h]!],
      new Set(),
    )
    out.faces = r.faces
    return finish(out, { mode: 'face', faces: r.joined }, 'the dissolve')
  }

  if (what === 'edge') {
    const chosen = new Set<number>()
    const touched = new Set<number>()
    for (const [a, b] of selectedEdges(out, sel)) {
      const h = halfEdge(t, a, b)
      if (h < 0 || t.twin[h]! < 0 || t.face[h] === t.face[t.twin[h]!]) continue
      chosen.add(ekey(a, b))
      join(t.face[h]!, t.face[t.twin[h]!]!)
      touched.add(a)
      touched.add(b)
    }
    if (!chosen.size)
      throw new MeshEditError('selection', 'no selected edge lies between two faces')
    const faces = new Set<number>()
    for (const k of chosen) {
      const h = halfEdge(t, ...unkey(k))
      faces.add(t.face[h]!)
      faces.add(t.face[t.twin[h]!]!)
    }
    setGroups(faces)
    const r = joinGroups(
      out,
      t,
      group,
      (h) =>
        t.twin[h]! >= 0 &&
        group[t.face[t.twin[h]!]!] === group[t.face[h]!] &&
        chosen.has(ekey(t.from[h]!, t.to[h]!)),
      new Set(),
    )
    out.faces = r.faces
    removeStraight(out, touched)
    return finish(out, { mode: 'face', faces: r.joined }, 'the dissolve')
  }

  if (what !== 'vertex') throw new MeshEditError('params', 'what must be vertex, edge or face')
  const verts = new Set(selectedVerts(out, sel))
  if (!verts.size) throw new MeshEditError('selection', 'no vertex is selected')
  const neighbours = neighbourSets(out)
  const two = new Set([...verts].filter((v) => neighbours.get(v)?.size === 2))
  const many = new Set([...verts].filter((v) => !two.has(v)))
  const faces = new Set<number>()
  for (let h = 0; h < t.from.length; h++)
    if (many.has(t.from[h]!)) {
      faces.add(t.face[h]!)
      const tw = t.twin[h]!
      if (tw >= 0) join(t.face[h]!, t.face[tw]!)
    }
  setGroups(faces)
  const r = joinGroups(
    out,
    t,
    group,
    (h) =>
      t.twin[h]! >= 0 &&
      group[t.face[t.twin[h]!]!] === group[t.face[h]!] &&
      (many.has(t.from[h]!) || many.has(t.to[h]!)),
    many,
  )
  out.faces = r.faces
  for (const v of two) dropVertex(out, v)
  return finish(out, { mode: 'vertex', verts: [] }, 'the dissolve')
}

function neighbourSets(mesh: EditMesh): Map<number, Set<number>> {
  const n = new Map<number, Set<number>>()
  const link = (a: number, b: number) => {
    let s = n.get(a)
    if (!s) n.set(a, (s = new Set()))
    s.add(b)
  }
  for (const f of mesh.faces)
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i]!
      const b = f.v[(i + 1) % f.v.length]!
      link(a, b)
      link(b, a)
    }
  return n
}

/** takes vertex `v` out of the faces around it when each keeps three corners */
function dropVertex(mesh: EditMesh, v: number): void {
  const faces = mesh.faces.filter((f) => f.v.includes(v))
  if (faces.some((f) => f.v.length <= 3)) return
  for (const f of faces) {
    const i = f.v.indexOf(v)
    f.v.splice(i, 1)
    if (f.uv) f.uv.splice(2 * i, 2)
  }
}

/** removes those of `candidates` that sit on a straight line between their only two neighbours */
function removeStraight(mesh: EditMesh, candidates: Set<number>): void {
  const neighbours = neighbourSets(mesh)
  for (const v of candidates) {
    const n = neighbours.get(v)
    if (!n || n.size !== 2) continue
    const [a, b] = [...n] as [number, number]
    const da = normalize(sub(pos(mesh, a), pos(mesh, v)))
    const db = normalize(sub(pos(mesh, b), pos(mesh, v)))
    if (length(cross(da, db)) < 1e-6 && dot(da, db) < 0) dropVertex(mesh, v)
  }
}

/** Fill: a face in each closed loop of selected boundary edges. */
export function fill(mesh: EditMesh, sel: MeshSelection): ToolResult {
  const out = cloneMesh(mesh)
  const t = topology(out)
  // the face needs b→a for each boundary half-edge a→b
  const after = new Map<number, number>()
  for (const [a, b] of selectedEdges(out, sel)) {
    const ab = halfEdge(t, a, b)
    const ba = halfEdge(t, b, a)
    const h = ab >= 0 && ba < 0 ? ab : ba >= 0 && ab < 0 ? ba : -1
    if (h < 0) continue
    if (after.has(t.to[h]!))
      throw new MeshEditError('selection', 'fill needs loops that do not touch')
    after.set(t.to[h]!, h)
  }
  if (!after.size)
    throw new MeshEditError('selection', 'fill needs a closed loop of boundary edges')
  const made: number[] = []
  const done = new Set<number>()
  for (const start of after.values()) {
    if (done.has(start)) continue
    const loop: number[] = []
    let h = start
    while (!done.has(h)) {
      done.add(h)
      loop.push(h)
      const n = after.get(t.from[h]!)
      if (n === undefined)
        throw new MeshEditError('selection', 'fill needs a closed loop of boundary edges')
      h = n
    }
    if (h !== start || loop.length < 3)
      throw new MeshEditError('selection', 'fill needs a closed loop of boundary edges')
    // vertex b of each needed edge b→a, with the UV its old face has there
    made.push(out.faces.length)
    out.faces.push({
      v: loop.map((x) => t.to[x]!),
      uv: out.hasUv
        ? loop.flatMap((x) => cornerUv(out.faces[t.face[x]!]!, next(t, x) - t.start[t.face[x]!]!))
        : null,
      m: out.faces[t.face[loop[0]!]!]!.m,
    })
  }
  return finish(out, { mode: 'face', faces: made }, 'the fill')
}
