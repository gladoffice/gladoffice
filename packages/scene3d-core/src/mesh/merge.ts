// SPDX-License-Identifier: Apache-2.0
/** Merge of vertices: at their centre, at the last selected one, or by distance. */
import {
  MIN_AREA,
  MeshEditError,
  cloneMesh,
  faceArea,
  setPos,
  vertexCount,
  type EditMesh,
  type Face,
} from './mesh'
import { selectedVerts, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'

export interface MergeParams {
  /** default `center` */
  at?: 'center' | 'last' | 'distance'
  /** for `distance`: metres (default 0.0001) */
  distance?: number
}

export function merge(mesh: EditMesh, sel: MeshSelection, p: MergeParams): ToolResult {
  const at = p.at ?? 'center'
  const verts =
    sel.mode === 'vertex'
      ? [...new Set((sel.verts ?? []).slice().reverse())].reverse()
      : selectedVerts(mesh, sel)
  const n = vertexCount(mesh)
  if (verts.some((v) => !Number.isInteger(v) || v < 0 || v >= n))
    throw new MeshEditError('selection', 'a selected vertex is out of range')
  if (verts.length < 2)
    throw new MeshEditError('selection', 'merge needs at least two selected vertices')
  const out = cloneMesh(mesh)
  const rep = Int32Array.from({ length: n }, (_, i) => i)
  if (at === 'center' || at === 'last') {
    const target = at === 'last' ? verts[verts.length - 1]! : Math.min(...verts)
    if (at === 'center') {
      const c = [0, 0, 0]
      for (const v of verts)
        for (let k = 0; k < 3; k++) c[k]! += mesh.positions[3 * v + k]! / verts.length
      setPos(out, target, [c[0]!, c[1]!, c[2]!])
    }
    for (const v of verts) rep[v] = target
  } else if (at === 'distance') {
    const d = p.distance ?? 1e-4
    if (!Number.isFinite(d) || d < 0)
      throw new MeshEditError('params', 'distance must be 0 or more')
    weldByDistance(mesh, verts, d, rep)
  } else throw new MeshEditError('params', 'at must be center, last or distance')
  collapse(out, rep)
  const kept = [...new Set(verts.map((v) => rep[v]!))]
  return finish(out, { mode: 'vertex', verts: kept }, 'the merge')
}

/** points each of `verts` at the lowest vertex of its cluster (vertices within `d`, chained) */
function weldByDistance(mesh: EditMesh, verts: number[], d: number, rep: Int32Array): void {
  const cell = Math.max(d, 1e-9)
  const grid = new Map<string, number[]>()
  const parent = new Map<number, number>()
  const find = (x: number): number => {
    let r = x
    while (parent.get(r)! !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  const p = mesh.positions
  for (const v of [...verts].sort((a, b) => a - b)) {
    parent.set(v, v)
    const ix = Math.floor(p[3 * v]! / cell)
    const iy = Math.floor(p[3 * v + 1]! / cell)
    const iz = Math.floor(p[3 * v + 2]! / cell)
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const w of grid.get(`${ix + dx},${iy + dy},${iz + dz}`) ?? []) {
            const ex = p[3 * w]! - p[3 * v]!
            const ey = p[3 * w + 1]! - p[3 * v + 1]!
            const ez = p[3 * w + 2]! - p[3 * v + 2]!
            if (ex * ex + ey * ey + ez * ez <= d * d) {
              const a = find(v)
              const b = find(w)
              if (a !== b) parent.set(Math.max(a, b), Math.min(a, b))
            }
          }
    const key = `${ix},${iy},${iz}`
    const bucket = grid.get(key)
    if (bucket) bucket.push(v)
    else grid.set(key, [v])
  }
  for (const v of verts) rep[v] = find(v)
}

/**
 * Renames vertices through `rep` and repairs the faces: repeated corners go, a face that
 * now passes a vertex twice splits in two, faces left without area go, and two faces on
 * the same vertices facing each other (an inner wall) both go.
 */
export function collapse(mesh: EditMesh, rep: Int32Array): void {
  const faces: Face[] = []
  for (const f of mesh.faces) {
    const v: number[] = []
    const uv: number[] = []
    f.v.forEach((x, i) => {
      const r = rep[x]!
      if (v.length && v[v.length - 1] === r) return
      v.push(r)
      if (f.uv) uv.push(f.uv[2 * i]!, f.uv[2 * i + 1]!)
    })
    while (v.length > 1 && v[0] === v[v.length - 1]) {
      v.pop()
      if (f.uv) uv.splice(-2)
    }
    for (const loop of loops(v, uv)) {
      const face: Face = { v: loop.v, uv: f.uv ? loop.uv : null, m: f.m }
      if (face.v.length >= 3 && faceArea(mesh, face) >= MIN_AREA) faces.push(face)
    }
  }
  // inner walls: the same vertices both ways
  const byKey = new Map<string, number[]>()
  faces.forEach((f, i) => {
    const k = [...f.v].sort((a, b) => a - b).join(',')
    const list = byKey.get(k)
    if (list) list.push(i)
    else byKey.set(k, [i])
  })
  const drop = new Set<number>()
  for (const list of byKey.values()) {
    if (list.length < 2) continue
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        if (drop.has(list[i]!) || drop.has(list[j]!)) continue
        if (reversed(faces[list[i]!]!.v, faces[list[j]!]!.v)) {
          drop.add(list[i]!)
          drop.add(list[j]!)
        } else drop.add(list[j]!)
      }
  }
  mesh.faces = faces.filter((_, i) => !drop.has(i))
}

/** whether polygon `b` is polygon `a` run backwards */
function reversed(a: number[], b: number[]): boolean {
  const n = a.length
  if (b.length !== n) return false
  const s = b.indexOf(a[0]!)
  if (s < 0) return false
  for (let i = 0; i < n; i++) if (a[i] !== b[(s - i + n) % n]) return false
  return true
}

/** splits a closed path that passes a vertex more than once into simple loops */
function loops(v: number[], uv: number[]): { v: number[]; uv: number[] }[] {
  const result: { v: number[]; uv: number[] }[] = []
  const path: number[] = []
  const puv: number[] = []
  const at = new Map<number, number>()
  v.forEach((x, i) => {
    const j = at.get(x)
    if (j !== undefined) {
      // cut out the loop that just closed at x
      result.push({ v: path.slice(j), uv: puv.slice(2 * j) })
      for (const y of path.slice(j + 1)) at.delete(y)
      path.length = j + 1
      puv.length = 2 * (j + 1)
      return
    }
    at.set(x, path.length)
    path.push(x)
    if (uv.length) puv.push(uv[2 * i]!, uv[2 * i + 1]!)
  })
  result.push({ v: path, uv: puv })
  return result
}
