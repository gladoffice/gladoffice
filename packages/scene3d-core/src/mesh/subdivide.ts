// SPDX-License-Identifier: Apache-2.0
/** Subdivide (flat), flip and recalculate normals, and the smooth shading switch. */
import {
  MeshEditError,
  addVertex,
  cloneMesh,
  cornerUv,
  ekey,
  faceCentre,
  flipFace,
  pos,
  type EditMesh,
  type Face,
} from './mesh'
import { selectedFaces, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'
import { lerp } from './vec'

/**
 * Subdivides the selected faces once, flat: a midpoint on each of their edges (also put
 * into the neighbouring faces' edges), a triangle into four triangles, a quad or larger
 * polygon into one quad per corner around its centre.
 */
export function subdivide(mesh: EditMesh, sel: MeshSelection): ToolResult {
  const out = cloneMesh(mesh)
  const faces = selectedFaces(mesh, sel)
  if (!faces.length) throw new MeshEditError('selection', 'no face is selected')
  const mids = new Map<number, number>()
  const mid = (a: number, b: number) => {
    const k = ekey(a, b)
    let id = mids.get(k)
    if (id === undefined) mids.set(k, (id = addVertex(out, lerp(pos(mesh, a), pos(mesh, b), 0.5))))
    return id
  }
  for (const fi of faces) {
    const f = mesh.faces[fi]!
    for (let i = 0; i < f.v.length; i++) mid(f.v[i]!, f.v[(i + 1) % f.v.length]!)
  }
  const avg = (f: Face, i: number, j: number) => {
    const a = cornerUv(f, i)
    const b = cornerUv(f, j)
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  const on = new Set(faces)
  const result: Face[] = []
  const extra: Face[] = []
  const made: number[] = []
  const madeExtra: number[] = []
  mesh.faces.forEach((f, fi) => {
    const n = f.v.length
    const uvc = (i: number) => (f.uv ? cornerUv(f, i) : [])
    const uvm = (i: number) => (f.uv ? avg(f, i, (i + 1) % n) : [])
    if (!on.has(fi)) {
      // a neighbour gets the midpoints of its edges that were split
      const v: number[] = []
      const uv: number[] = []
      for (let i = 0; i < n; i++) {
        v.push(f.v[i]!)
        uv.push(...uvc(i))
        const m = mids.get(ekey(f.v[i]!, f.v[(i + 1) % n]!))
        if (m !== undefined) {
          v.push(m)
          uv.push(...uvm(i))
        }
      }
      result.push({ v, uv: f.uv ? uv : null, m: f.m })
      return
    }
    const m = (i: number) => mids.get(ekey(f.v[i]!, f.v[(i + 1) % n]!))!
    const pieces: Face[] = []
    if (n === 3) {
      for (let i = 0; i < 3; i++) {
        const p = (i + 2) % 3
        pieces.push({
          v: [f.v[i]!, m(i), m(p)],
          uv: f.uv ? [...uvc(i), ...uvm(i), ...uvm(p)] : null,
          m: f.m,
        })
      }
      pieces.push({
        v: [m(0), m(1), m(2)],
        uv: f.uv ? [...uvm(0), ...uvm(1), ...uvm(2)] : null,
        m: f.m,
      })
    } else {
      const c = addVertex(out, faceCentre(mesh, f))
      const uvC = [0, 0]
      if (f.uv)
        for (let i = 0; i < n; i++) {
          uvC[0]! += f.uv[2 * i]! / n
          uvC[1]! += f.uv[2 * i + 1]! / n
        }
      for (let i = 0; i < n; i++) {
        const p = (i + n - 1) % n
        pieces.push({
          v: [f.v[i]!, m(i), c, m(p)],
          uv: f.uv ? [...uvc(i), ...uvm(i), ...uvC, ...uvm(p)] : null,
          m: f.m,
        })
      }
    }
    made.push(result.length)
    result.push(pieces[0]!)
    for (const piece of pieces.slice(1)) {
      madeExtra.push(extra.length)
      extra.push(piece)
    }
  })
  out.faces = [...result, ...extra]
  return finish(
    out,
    { mode: 'face', faces: [...made, ...madeExtra.map((i) => i + result.length)] },
    'the subdivision',
  )
}

/** the faces linked by edges to `faces` */
function linkedFaces(mesh: EditMesh, faces: number[]): number[] {
  const byEdge = new Map<number, number[]>()
  mesh.faces.forEach((f, fi) => {
    for (let i = 0; i < f.v.length; i++) {
      const k = ekey(f.v[i]!, f.v[(i + 1) % f.v.length]!)
      const list = byEdge.get(k)
      if (list) list.push(fi)
      else byEdge.set(k, [fi])
    }
  })
  const seen = new Set(faces)
  const stack = [...faces]
  while (stack.length) {
    const f = mesh.faces[stack.pop()!]!
    for (let i = 0; i < f.v.length; i++)
      for (const g of byEdge.get(ekey(f.v[i]!, f.v[(i + 1) % f.v.length]!))!)
        if (!seen.has(g)) {
          seen.add(g)
          stack.push(g)
        }
  }
  return [...seen].sort((a, b) => a - b)
}

/**
 * Flip: reverses the normals of the selected faces and of every face linked to them, since
 * an edit mesh keeps the normals of a connected part consistent.
 */
export function flip(mesh: EditMesh, sel: MeshSelection): ToolResult {
  const faces = selectedFaces(mesh, sel)
  if (!faces.length) throw new MeshEditError('selection', 'no face is selected')
  const out = cloneMesh(mesh)
  for (const f of linkedFaces(out, faces)) flipFace(out.faces[f]!)
  return finish(out, sel, 'the flip')
}

/**
 * Recalculate normals: each part (linked to the selection, or every part when nothing is
 * selected) that encloses a negative volume is turned inside out, so its normals point out.
 */
export function recalcNormals(mesh: EditMesh, sel: MeshSelection): ToolResult {
  const out = cloneMesh(mesh)
  let pending = selectedFaces(mesh, sel)
  if (!pending.length) pending = mesh.faces.map((_, i) => i)
  const done = new Set<number>()
  for (const s of pending) {
    if (done.has(s)) continue
    const part = linkedFaces(out, [s])
    for (const f of part) done.add(f)
    // signed volume around the part's centre
    const c = [0, 0, 0]
    let count = 0
    for (const f of part)
      for (const v of out.faces[f]!.v) {
        for (let k = 0; k < 3; k++) c[k]! += out.positions[3 * v + k]!
        count++
      }
    for (let k = 0; k < 3; k++) c[k]! /= count
    let vol = 0
    for (const f of part) {
      const v = out.faces[f]!.v
      const p0 = pos(out, v[0]!).map((x, k) => x - c[k]!)
      for (let i = 1; i + 1 < v.length; i++) {
        const p1 = pos(out, v[i]!).map((x, k) => x - c[k]!)
        const p2 = pos(out, v[i + 1]!).map((x, k) => x - c[k]!)
        vol +=
          p0[0]! * (p1[1]! * p2[2]! - p1[2]! * p2[1]!) -
          p0[1]! * (p1[0]! * p2[2]! - p1[2]! * p2[0]!) +
          p0[2]! * (p1[0]! * p2[1]! - p1[1]! * p2[0]!)
      }
    }
    if (vol < -1e-12) for (const f of part) flipFace(out.faces[f]!)
  }
  return finish(out, sel, 'recalculating normals')
}

export interface ShadeParams {
  smooth: boolean
}

/** smooth or flat normals for the whole mesh */
export function shade(mesh: EditMesh, sel: MeshSelection, p: ShadeParams): ToolResult {
  if (typeof p.smooth !== 'boolean')
    throw new MeshEditError('params', 'smooth must be true or false')
  const out = cloneMesh(mesh)
  out.smooth = p.smooth
  return finish(out, sel, 'shading')
}
