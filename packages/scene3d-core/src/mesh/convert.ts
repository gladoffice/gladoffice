// SPDX-License-Identifier: Apache-2.0
/**
 * Edit mesh ↔ three.js `BufferGeometry` (docs/spec/scene3d.md, Phase 2: modelling).
 *
 * Out: every face's corners become their own vertices (so flat normals and UV seams need no
 * splitting), each face is ear-clipped into triangles, faces keep their order, and a run of
 * faces with one material is one geometry group. The geometry remembers its polygons in a
 * hidden (not enumerable, so never exported) `userData.gdMesh`, so reading it back gives the
 * same mesh with the same vertex and face numbers.
 *
 * In: without that record, positions are welded by distance (1e-5), degenerate triangles
 * dropped, and triangles grouped back into polygons: a flat closed fan of triangles around a
 * vertex becomes one polygon without that vertex (a cylinder's cap), and two flat triangles
 * that form a convex quad become a quad (first a triangle with the next one, then with the
 * neighbour across its longest edge). Normals are made consistent; a face that cannot share
 * an edge consistently (a non-manifold edge) gets its own copies of that edge's vertices.
 */
import { BufferAttribute, BufferGeometry } from 'three'
import {
  MIN_AREA,
  checkLimit,
  compact,
  dkey,
  ekey,
  flipFace,
  newell,
  topology,
  triangleCount,
  validate,
  vertexCount,
  type EditMesh,
  type Face,
  MeshEditError,
} from './mesh'
import { cross, dot, length, normalize, sub, type Vec3 } from './vec'

/** vertices closer than this (metres) are one vertex */
export const WELD_DISTANCE = 1e-5
/** triangles whose normals differ by less than about 0.08° are coplanar */
const COPLANAR = 1 - 1e-6

interface Hint {
  sizes: Int32Array
  corners: Int32Array
  smooth: boolean
}

const HINT = 'gdMesh'

function readHint(geometry: BufferGeometry): Hint | null {
  const hint = (geometry.userData as Record<string, unknown>)[HINT] as Hint | undefined
  return hint && hint.sizes instanceof Int32Array && hint.corners instanceof Int32Array
    ? hint
    : null
}

/** the material index of each triangle, from the geometry's groups */
function triangleMaterials(geometry: BufferGeometry, triangles: number): Int32Array {
  const m = new Int32Array(triangles)
  for (const g of geometry.groups) {
    const first = Math.floor(g.start / 3)
    const last = Math.min(triangles, Math.floor((g.start + g.count) / 3))
    for (let t = first; t < last; t++) m[t] = g.materialIndex ?? 0
  }
  return m
}

/** Reads a geometry into an edit mesh. Throws a `MeshEditError` past the triangle limit. */
export function fromGeometry(geometry: BufferGeometry): EditMesh {
  const position = geometry.getAttribute('position')
  if (!position) throw new MeshEditError('geometry', 'the geometry has no positions')
  const index = geometry.getIndex()
  const triangles = Math.floor((index ? index.count : position.count) / 3)
  checkLimit(triangles)
  const fromHint = readHint(geometry) ? meshFromHint(geometry, triangles) : null
  if (fromHint) return fromHint
  return meshFromTriangles(geometry, triangles)
}

function meshFromHint(geometry: BufferGeometry, triangles: number): EditMesh | null {
  const hint = readHint(geometry)!
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const uv = geometry.getAttribute('uv')
  const { sizes, corners } = hint
  let total = 0
  let tris = 0
  for (const s of sizes) {
    if (s < 3) return null
    total += s
    tris += s - 2
  }
  if (total !== position.count || corners.length !== total || !index || index.count !== 3 * tris)
    return null
  if (tris !== triangles) return null
  let vertices = 0
  for (const c of corners) {
    if (c < 0) return null
    if (c + 1 > vertices) vertices = c + 1
  }
  const positions = new Array<number>(3 * vertices).fill(NaN)
  for (let i = 0; i < total; i++) {
    const v = corners[i]!
    if (Number.isNaN(positions[3 * v])) {
      positions[3 * v] = position.getX(i)
      positions[3 * v + 1] = position.getY(i)
      positions[3 * v + 2] = position.getZ(i)
    }
  }
  const materials = triangleMaterials(geometry, triangles)
  const faces: Face[] = []
  let corner = 0
  let tri = 0
  for (const s of sizes) {
    const v: number[] = []
    const fuv: number[] | null = uv ? [] : null
    for (let i = 0; i < s; i++) {
      v.push(corners[corner + i]!)
      if (fuv) fuv.push(uv.getX(corner + i), uv.getY(corner + i))
    }
    faces.push({ v, uv: fuv, m: materials[tri]! })
    corner += s
    tri += s - 2
  }
  const mesh: EditMesh = {
    positions,
    faces,
    hasUv: !!uv,
    smooth: hint.smooth,
    groups: geometry.groups.length > 0,
  }
  compact(mesh)
  return validate(mesh).length ? null : mesh
}

/** welds positions by distance; returns the welded vertex of each attribute vertex */
function weld(geometry: BufferGeometry): { map: Int32Array; positions: number[] } {
  const position = geometry.getAttribute('position')
  const n = position.count
  const map = new Int32Array(n)
  const positions: number[] = []
  const grid = new Map<number, number[]>()
  const cell = WELD_DISTANCE
  const eps2 = WELD_DISTANCE * WELD_DISTANCE
  const hash = (x: number, y: number, z: number) =>
    (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) | 0
  for (let i = 0; i < n; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const fx = x / cell
    const fy = y / cell
    const fz = z / cell
    const ix = Math.floor(fx)
    const iy = Math.floor(fy)
    const iz = Math.floor(fz)
    // the two nearest cells per axis hold every point within one cell size
    const sx = fx - ix < 0.5 ? -1 : 1
    const sy = fy - iy < 0.5 ? -1 : 1
    const sz = fz - iz < 0.5 ? -1 : 1
    let found = -1
    search: for (let c = 0; c < 8; c++) {
      const bucket = grid.get(
        hash(ix + (c & 1 ? sx : 0), iy + (c & 2 ? sy : 0), iz + (c & 4 ? sz : 0)),
      )
      if (!bucket) continue
      for (const w of bucket) {
        const ex = positions[3 * w]! - x
        const ey = positions[3 * w + 1]! - y
        const ez = positions[3 * w + 2]! - z
        if (ex * ex + ey * ey + ez * ez <= eps2) {
          found = w
          break search
        }
      }
    }
    if (found < 0) {
      found = positions.length / 3
      positions.push(x, y, z)
      const k = hash(ix, iy, iz)
      const bucket = grid.get(k)
      if (bucket) bucket.push(found)
      else grid.set(k, [found])
    }
    map[i] = found
  }
  return { map, positions }
}

interface Group {
  first: number
  v: number[]
  /** attribute vertex of each corner, for its UV */
  c: number[]
  m: number
}

function meshFromTriangles(geometry: BufferGeometry, triangles: number): EditMesh {
  const index = geometry.getIndex()
  const uv = geometry.getAttribute('uv')
  const { map, positions } = weld(geometry)
  const materials = triangleMaterials(geometry, triangles)
  const P = (v: number): Vec3 => [positions[3 * v]!, positions[3 * v + 1]!, positions[3 * v + 2]!]

  // triangles over welded vertices, without degenerate ones
  const tv: number[] = [] // welded vertices, 3 per kept triangle
  const tc: number[] = [] // attribute vertices, 3 per kept triangle
  const tm: number[] = []
  const tn: Vec3[] = []
  for (let t = 0; t < triangles; t++) {
    const c0 = index ? index.getX(3 * t) : 3 * t
    const c1 = index ? index.getX(3 * t + 1) : 3 * t + 1
    const c2 = index ? index.getX(3 * t + 2) : 3 * t + 2
    const a = map[c0]!
    const b = map[c1]!
    const c = map[c2]!
    if (a === b || b === c || a === c) continue
    const n = cross(sub(P(b), P(a)), sub(P(c), P(a)))
    if (length(n) / 2 < MIN_AREA) continue
    tv.push(a, b, c)
    tc.push(c0, c1, c2)
    tm.push(materials[t]!)
    tn.push(normalize(n))
  }
  const T = tm.length
  const V = positions.length / 3
  const sameUv = (c0: number, c1: number) =>
    !uv ||
    (Math.abs(uv.getX(c0) - uv.getX(c1)) < 1e-6 && Math.abs(uv.getY(c0) - uv.getY(c1)) < 1e-6)
  const coplanar = (s: number, t: number) => tm[s] === tm[t] && dot(tn[s]!, tn[t]!) > COPLANAR

  // undirected edge → triangles, vertex → triangles
  const vOffset = new Int32Array(V + 1)
  for (let i = 0; i < 3 * T; i++) vOffset[tv[i]! + 1]!++
  for (let v = 0; v < V; v++) vOffset[v + 1]! += vOffset[v]!
  const vFill = vOffset.slice(0, V)
  const vTris = new Int32Array(3 * T)
  for (let t = 0; t < T; t++) for (let i = 0; i < 3; i++) vTris[vFill[tv[3 * t + i]!]!++] = t
  /** the triangles on edge {a, b} */
  const edgeTris = (a: number, b: number): number[] => {
    const r: number[] = []
    for (let i = vOffset[a]!; i < vOffset[a + 1]!; i++) {
      const t = vTris[i]!
      if (tv[3 * t] === b || tv[3 * t + 1] === b || tv[3 * t + 2] === b) r.push(t)
    }
    return r
  }

  const used = new Uint8Array(T)
  const groups: Group[] = []

  // flat closed fans whose outer edges are creases or boundaries: one polygon without the centre
  for (let v = 0; v < V; v++) {
    const fan = Array.from(vTris.subarray(vOffset[v], vOffset[v + 1]))
    if (fan.length < 3 || fan.some((t) => used[t] || !coplanar(fan[0]!, t))) continue
    const nextOf = new Map<number, { to: number; corner: number }>()
    let ok = true
    for (const t of fan) {
      const i = tv.indexOf(v, 3 * t) - 3 * t
      if (i < 0 || i > 2) {
        ok = false
        break
      }
      const x = tv[3 * t + ((i + 1) % 3)]!
      const y = tv[3 * t + ((i + 2) % 3)]!
      // closed around v: both spokes have exactly two triangles, both in the fan
      for (const s of [x, y]) {
        const spoke = edgeTris(v, s)
        if (spoke.length !== 2) ok = false
      }
      // the outer edge is a crease or a boundary
      for (const u of edgeTris(x, y)) if (u !== t && coplanar(t, u)) ok = false
      if (!ok || nextOf.has(x)) {
        ok = false
        break
      }
      nextOf.set(x, { to: y, corner: tc[3 * t + ((i + 1) % 3)]! })
    }
    if (!ok) continue
    // the ring, and the same UV for a ring vertex from both of its triangles
    for (const t of fan) {
      const i = tv.indexOf(v, 3 * t) - 3 * t
      const y = tv[3 * t + ((i + 2) % 3)]!
      const n = nextOf.get(y)
      if (!n || !sameUv(n.corner, tc[3 * t + ((i + 2) % 3)]!)) ok = false
    }
    if (!ok) continue
    const first = Math.min(...fan)
    const i0 = tv.indexOf(v, 3 * first) - 3 * first
    const startV = tv[3 * first + ((i0 + 1) % 3)]!
    const ring: number[] = []
    const cs: number[] = []
    let x = startV
    for (let k = 0; k < fan.length; k++) {
      const n = nextOf.get(x)!
      ring.push(x)
      cs.push(n.corner)
      x = n.to
    }
    if (x !== startV || new Set(ring).size !== ring.length) continue
    for (const t of fan) used[t] = 1
    groups.push({ first, v: ring, c: cs, m: tm[first]! })
  }

  // two flat triangles forming a convex quad
  const pairWith = (t: number, u: number): boolean => {
    if (used[t] || used[u] || t === u || !coplanar(t, u)) return false
    for (let i = 0; i < 3; i++) {
      const p = tv[3 * t + i]!
      const q = tv[3 * t + ((i + 1) % 3)]!
      const r = tv[3 * t + ((i + 2) % 3)]!
      for (let j = 0; j < 3; j++) {
        if (tv[3 * u + j] !== q || tv[3 * u + ((j + 1) % 3)] !== p) continue
        const x = tv[3 * u + ((j + 2) % 3)]!
        if (x === r) return false
        if (!sameUv(tc[3 * t + i]!, tc[3 * u + ((j + 1) % 3)]!)) return false
        if (!sameUv(tc[3 * t + ((i + 1) % 3)]!, tc[3 * u + j]!)) return false
        const quad = [p, x, q, r]
        const n = tn[t]!
        for (let k = 0; k < 4; k++) {
          const a = P(quad[(k + 3) % 4]!)
          const b = P(quad[k]!)
          const c = P(quad[(k + 1) % 4]!)
          if (dot(cross(sub(b, a), sub(c, b)), n) <= 1e-14) return false
        }
        used[t] = 1
        used[u] = 1
        groups.push({
          first: Math.min(t, u),
          v: quad,
          c: [
            tc[3 * t + i]!,
            tc[3 * u + ((j + 2) % 3)]!,
            tc[3 * t + ((i + 1) % 3)]!,
            tc[3 * t + ((i + 2) % 3)]!,
          ],
          m: tm[t]!,
        })
        return true
      }
    }
    return false
  }
  for (let t = 0; t + 1 < T; t++) pairWith(t, t + 1)
  const edgeLength = (a: number, b: number) => length(sub(P(a), P(b)))
  const longest = (t: number, a: number, b: number) => {
    const l = edgeLength(a, b) * (1 + 1e-9)
    for (let i = 0; i < 3; i++)
      if (edgeLength(tv[3 * t + i]!, tv[3 * t + ((i + 1) % 3)]!) > l) return false
    return true
  }
  for (let t = 0; t < T; t++) {
    if (used[t]) continue
    for (let i = 0; i < 3 && !used[t]; i++) {
      const a = tv[3 * t + i]!
      const b = tv[3 * t + ((i + 1) % 3)]!
      const list = edgeTris(a, b)
      if (list.length !== 2) continue
      const u = list[0] === t ? list[1]! : list[0]!
      if (longest(t, a, b) && longest(u, a, b)) pairWith(t, u)
    }
  }
  for (let t = 0; t < T; t++)
    if (!used[t])
      groups.push({
        first: t,
        v: tv.slice(3 * t, 3 * t + 3),
        c: tc.slice(3 * t, 3 * t + 3),
        m: tm[t]!,
      })
  groups.sort((a, b) => a.first - b.first)

  const faces: Face[] = groups.map((g) => ({
    v: g.v,
    uv: uv ? g.c.flatMap((c) => [uv.getX(c), uv.getY(c)]) : null,
    m: g.m,
  }))
  const mesh: EditMesh = {
    positions,
    faces,
    hasUv: !!uv,
    smooth: false,
    groups: geometry.groups.length > 0,
  }
  // without a directed edge used twice, windings already agree and no edge has three faces
  if (topology(mesh).duplicates) {
    orient(mesh)
    splitConflicts(mesh)
  }
  compact(mesh)
  return mesh
}

/** makes face windings agree across shared edges, keeping the first face of each part as it is */
function orient(mesh: EditMesh): void {
  const edgeFaces = new Map<number, number[]>()
  mesh.faces.forEach((f, fi) => {
    for (let i = 0; i < f.v.length; i++) {
      const k = ekey(f.v[i]!, f.v[(i + 1) % f.v.length]!)
      const list = edgeFaces.get(k)
      if (list) list.push(fi)
      else edgeFaces.set(k, [fi])
    }
  })
  const uses = (f: Face, a: number, b: number) => {
    for (let i = 0; i < f.v.length; i++)
      if (f.v[i] === a && f.v[(i + 1) % f.v.length] === b) return true
    return false
  }
  const seen = new Uint8Array(mesh.faces.length)
  for (let s = 0; s < mesh.faces.length; s++) {
    if (seen[s]) continue
    seen[s] = 1
    const queue = [s]
    while (queue.length) {
      const f = mesh.faces[queue.pop()!]!
      for (let i = 0; i < f.v.length; i++) {
        const a = f.v[i]!
        const b = f.v[(i + 1) % f.v.length]!
        const list = edgeFaces.get(ekey(a, b))!
        if (list.length !== 2) continue
        for (const g of list) {
          if (seen[g]) continue
          seen[g] = 1
          if (uses(mesh.faces[g]!, a, b)) flipFace(mesh.faces[g]!)
          queue.push(g)
        }
      }
    }
  }
}

/** gives a face that would use a directed edge twice, or an edge a third time, its own vertices there */
function splitConflicts(mesh: EditMesh): void {
  const directed = new Set<number>()
  const count = new Map<number, number>()
  for (const f of mesh.faces) {
    const n = f.v.length
    const bad = new Set<number>()
    for (let i = 0; i < n; i++) {
      const a = f.v[i]!
      const b = f.v[(i + 1) % n]!
      if (directed.has(dkey(a, b)) || (count.get(ekey(a, b)) ?? 0) >= 2) {
        bad.add(i)
        bad.add((i + 1) % n)
      }
    }
    for (const i of bad) {
      const v = f.v[i]!
      f.v[i] = vertexCount(mesh)
      mesh.positions.push(
        mesh.positions[3 * v]!,
        mesh.positions[3 * v + 1]!,
        mesh.positions[3 * v + 2]!,
      )
    }
    for (let i = 0; i < n; i++) {
      const a = f.v[i]!
      const b = f.v[(i + 1) % n]!
      directed.add(dkey(a, b))
      count.set(ekey(a, b), (count.get(ekey(a, b)) ?? 0) + 1)
    }
  }
}

/**
 * Triangulates a polygon of the mesh by ear clipping in its own plane (concave polygons
 * included). Returns corner numbers, three per triangle.
 */
export function triangulate(mesh: EditMesh, v: readonly number[]): number[] {
  const n = v.length
  if (n === 3) return [0, 1, 2]
  const nrm = newell(mesh, v)
  const ax = Math.abs(nrm[0])
  const ay = Math.abs(nrm[1])
  const az = Math.abs(nrm[2])
  // drop the dominant axis; keep the winding positive around the normal
  const [i, j, s] =
    az >= ax && az >= ay
      ? [0, 1, Math.sign(nrm[2])]
      : ax >= ay
        ? [1, 2, Math.sign(nrm[0])]
        : [2, 0, Math.sign(nrm[1])]
  const sign = s || 1
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  let size = 0
  for (let k = 0; k < n; k++) {
    xs[k] = mesh.positions[3 * v[k]! + i]!
    ys[k] = mesh.positions[3 * v[k]! + j]! * sign
  }
  for (let k = 0; k < n; k++)
    size = Math.max(size, Math.abs(xs[k]! - xs[0]!), Math.abs(ys[k]! - ys[0]!))
  const eps = size * size * 1e-12
  const area2 = (a: number, b: number, c: number) =>
    (xs[b]! - xs[a]!) * (ys[c]! - ys[a]!) - (ys[b]! - ys[a]!) * (xs[c]! - xs[a]!)

  if (n === 4) {
    if (area2(0, 1, 2) > eps && area2(0, 2, 3) > eps) return [0, 1, 2, 0, 2, 3]
    if (area2(1, 2, 3) > eps && area2(1, 3, 0) > eps) return [1, 2, 3, 1, 3, 0]
  }
  const out: number[] = []
  const idx: number[] = Array.from({ length: n }, (_, k) => k)
  const inside = (p: number, a: number, b: number, c: number) =>
    area2(a, b, p) >= -eps && area2(b, c, p) >= -eps && area2(c, a, p) >= -eps
  const samePoint = (p: number, q: number) => xs[p] === xs[q] && ys[p] === ys[q]
  while (idx.length > 3) {
    const m = idx.length
    let clipped = false
    for (const strict of [true, false]) {
      for (let k = 0; k < m && !clipped; k++) {
        const a = idx[(k + m - 1) % m]!
        const b = idx[k]!
        const c = idx[(k + 1) % m]!
        const ar = area2(a, b, c)
        if (strict ? ar <= eps : ar < -eps) continue
        let ear = true
        if (ar > eps)
          for (const p of idx) {
            if (
              p === a ||
              p === b ||
              p === c ||
              samePoint(p, a) ||
              samePoint(p, b) ||
              samePoint(p, c)
            )
              continue
            if (inside(p, a, b, c)) {
              ear = false
              break
            }
          }
        if (!ear) continue
        out.push(a, b, c)
        idx.splice(k, 1)
        clipped = true
      }
      if (clipped) break
    }
    if (!clipped) {
      // a self-intersecting outline: fan what is left
      for (let k = 1; k + 1 < idx.length; k++) out.push(idx[0]!, idx[k]!, idx[k + 1]!)
      return out
    }
  }
  out.push(idx[0]!, idx[1]!, idx[2]!)
  return out
}

export interface ToGeometryOptions {
  /** smooth normals (default: the mesh's own setting, flat unless set) */
  smooth?: boolean
}

/** Writes an edit mesh as an indexed `BufferGeometry` with positions, normals, UVs and groups. */
export function toGeometry(mesh: EditMesh, options: ToGeometryOptions = {}): BufferGeometry {
  const smooth = options.smooth ?? mesh.smooth
  let corners = 0
  for (const f of mesh.faces) corners += f.v.length
  const tris = triangleCount(mesh)
  const position = new Float32Array(3 * corners)
  const normal = new Float32Array(3 * corners)
  const uv = mesh.hasUv ? new Float32Array(2 * corners) : null
  const index = corners > 65535 ? new Uint32Array(3 * tris) : new Uint16Array(3 * tris)
  const sizes = new Int32Array(mesh.faces.length)
  const cornerVerts = new Int32Array(corners)
  const faceNormals = mesh.faces.map((f) => normalize(newell(mesh, f.v)))

  let vertexNormals: Float64Array | null = null
  if (smooth) {
    // angle-weighted face normals around each vertex
    vertexNormals = new Float64Array(mesh.positions.length)
    mesh.faces.forEach((f, fi) => {
      const n = f.v.length
      for (let k = 0; k < n; k++) {
        const p = f.v[k]!
        const a = sub(pos3(mesh, f.v[(k + n - 1) % n]!), pos3(mesh, p))
        const b = sub(pos3(mesh, f.v[(k + 1) % n]!), pos3(mesh, p))
        const la = length(a)
        const lb = length(b)
        const w = la > 0 && lb > 0 ? Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (la * lb)))) : 0
        const fn = faceNormals[fi]!
        vertexNormals![3 * p]! += fn[0] * w
        vertexNormals![3 * p + 1]! += fn[1] * w
        vertexNormals![3 * p + 2]! += fn[2] * w
      }
    })
  }

  const geometry = new BufferGeometry()
  let c = 0
  let t = 0
  let groupStart = 0
  let groupMaterial = -1
  const writeGroups = mesh.groups || mesh.faces.some((f) => f.m !== 0)
  mesh.faces.forEach((f, fi) => {
    const n = f.v.length
    sizes[fi] = n
    const fn = faceNormals[fi]!
    for (let k = 0; k < n; k++) {
      const p = f.v[k]!
      cornerVerts[c + k] = p
      position[3 * (c + k)] = mesh.positions[3 * p]!
      position[3 * (c + k) + 1] = mesh.positions[3 * p + 1]!
      position[3 * (c + k) + 2] = mesh.positions[3 * p + 2]!
      const vn = vertexNormals
        ? normalize([vertexNormals[3 * p]!, vertexNormals[3 * p + 1]!, vertexNormals[3 * p + 2]!])
        : fn
      normal[3 * (c + k)] = vn[0]
      normal[3 * (c + k) + 1] = vn[1]
      normal[3 * (c + k) + 2] = vn[2]
      if (uv && f.uv) {
        uv[2 * (c + k)] = f.uv[2 * k]!
        uv[2 * (c + k) + 1] = f.uv[2 * k + 1]!
      }
    }
    if (writeGroups && f.m !== groupMaterial) {
      if (groupMaterial >= 0) geometry.addGroup(3 * groupStart, 3 * (t - groupStart), groupMaterial)
      groupStart = t
      groupMaterial = f.m
    }
    const local = triangulate(mesh, f.v)
    for (let k = 0; k < local.length; k++) index[3 * t + k] = c + local[k]!
    t += local.length / 3
    c += n
  })
  if (writeGroups && groupMaterial >= 0)
    geometry.addGroup(3 * groupStart, 3 * (t - groupStart), groupMaterial)
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('normal', new BufferAttribute(normal, 3))
  if (uv) geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(new BufferAttribute(index, 1))
  Object.defineProperty(geometry.userData, HINT, {
    value: { sizes, corners: cornerVerts, smooth } satisfies Hint,
    enumerable: false,
    configurable: true,
    writable: true,
  })
  return geometry
}

function pos3(mesh: EditMesh, i: number): Vec3 {
  return [mesh.positions[3 * i]!, mesh.positions[3 * i + 1]!, mesh.positions[3 * i + 2]!]
}
