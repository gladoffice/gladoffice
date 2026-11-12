// SPDX-License-Identifier: Apache-2.0
/** Loop cut: new edge loops across the ring of quads through an edge. */
import {
  MeshEditError,
  addVertex,
  cloneMesh,
  cornerUv,
  ekey,
  pos,
  topology,
  type EditMesh,
  type Face,
} from './mesh'
import { ringWalk, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'
import { dot, lerp, sub, type Vec3 } from './vec'

export interface LoopCutParams {
  /** 1 to 16 */
  cuts?: number
  /** −1 < slide < 1: the cuts move together by this many times their spacing (0: evenly spaced) */
  slide?: number
}

/**
 * Cuts the ring of quads across the selected edge (the first edge of an edge selection)
 * with `cuts` loops. Faces at an open ring's ends that are not quads get the new vertices
 * on their edge. The new edges are selected.
 */
export function loopCut(mesh: EditMesh, sel: MeshSelection, p: LoopCutParams): ToolResult {
  const cuts = p.cuts ?? 1
  const slide = p.slide ?? 0
  if (!Number.isInteger(cuts) || cuts < 1 || cuts > 16)
    throw new MeshEditError('params', 'cuts must be a whole number from 1 to 16')
  if (!Number.isFinite(slide) || slide <= -1 || slide >= 1)
    throw new MeshEditError('params', 'slide must be more than −1 and less than 1')
  const first = sel.mode === 'edge' ? sel.edges?.[0] : undefined
  if (!first) throw new MeshEditError('selection', 'loop cut takes one selected edge')
  const t = topology(mesh)
  const ring = ringWalk(t, mesh, first[0], first[1])
  if (!ring.faces.length) throw new MeshEditError('selection', 'there is no quad across that edge')

  const out = cloneMesh(mesh)
  const P = (i: number): Vec3 => pos(out, i)
  const at = Array.from({ length: cuts }, (_, i) => (i + 1 + slide) / (cuts + 1))
  const cutsOn = new Map<number, { a: number; ids: number[] }>()
  for (const [a, b] of ring.edges)
    cutsOn.set(ekey(a, b), { a, ids: at.map((x) => addVertex(out, lerp(P(a), P(b), x))) })
  /** the new vertices on edge x→y, in order from x, or null when it is not cut */
  const along = (x: number, y: number): number[] | null => {
    const c = cutsOn.get(ekey(x, y))
    if (!c) return null
    return c.a === x ? c.ids : c.ids.slice().reverse()
  }
  /** a point's UV on the edge from corner i to corner j of a face */
  const uvOn = (f: Face, i: number, j: number, id: number): number[] => {
    const a = P(f.v[i]!)
    const e = sub(P(f.v[j]!), a)
    const s = dot(sub(P(id), a), e) / dot(e, e)
    const ua = cornerUv(f, i)
    const ub = cornerUv(f, j)
    return [ua[0] + (ub[0] - ua[0]) * s, ua[1] + (ub[1] - ua[1]) * s]
  }

  const inRing = new Set(ring.faces)
  const faces: Face[] = []
  const extra: Face[] = []
  const edges: [number, number][] = []
  mesh.faces.forEach((f, fi) => {
    const n = f.v.length
    if (inRing.has(fi)) {
      let k = 0
      while (
        k < 4 &&
        !(along(f.v[k]!, f.v[(k + 1) % 4]!) && along(f.v[(k + 2) % 4]!, f.v[(k + 3) % 4]!))
      )
        k++
      if (k < 4) {
        const c = [0, 1, 2, 3].map((i) => (k + i) % 4)
        const left = [f.v[c[0]!]!, ...along(f.v[c[0]!]!, f.v[c[1]!]!)!, f.v[c[1]!]!]
        const right = [f.v[c[3]!]!, ...along(f.v[c[3]!]!, f.v[c[2]!]!)!, f.v[c[2]!]!]
        const uvl = left.map((id) => uvOn(f, c[0]!, c[1]!, id))
        const uvr = right.map((id) => uvOn(f, c[3]!, c[2]!, id))
        for (let i = 0; i <= cuts; i++) {
          const q: Face = {
            v: [left[i]!, left[i + 1]!, right[i + 1]!, right[i]!],
            uv: f.uv ? [...uvl[i]!, ...uvl[i + 1]!, ...uvr[i + 1]!, ...uvr[i]!] : null,
            m: f.m,
          }
          if (i === 0) faces.push(q)
          else extra.push(q)
          if (i > 0) edges.push([left[i]!, right[i]!])
        }
        return
      }
    }
    // a face beside the ring: the new vertices go into its cut edge
    const v: number[] = []
    const uv: number[] = []
    for (let i = 0; i < n; i++) {
      v.push(f.v[i]!)
      if (f.uv) uv.push(f.uv[2 * i]!, f.uv[2 * i + 1]!)
      const mid = along(f.v[i]!, f.v[(i + 1) % n]!)
      if (mid)
        for (const id of mid) {
          v.push(id)
          if (f.uv) uv.push(...uvOn(f, i, (i + 1) % n, id))
        }
    }
    faces.push({ v, uv: f.uv ? uv : null, m: f.m })
  })
  out.faces = [...faces, ...extra]
  return finish(out, { mode: 'edge', edges }, 'the loop cut')
}
