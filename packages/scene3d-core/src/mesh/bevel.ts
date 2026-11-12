// SPDX-License-Identifier: Apache-2.0
/**
 * Bevel of edges (1 to 8 segments) and of vertices (one segment).
 *
 * Around each vertex `v` it touches, every face corner at `v` is replaced by new points:
 * where both of the corner's edges are bevelled, the point where the two edges' offsets
 * (by `width`, inside the face) meet; where one is, a point on the other edge at `width`
 * from the bevelled one; where neither is, a point on each edge (at the distance the
 * neighbouring corners ask for, or `width`). A bevelled edge becomes a strip of `segments`
 * quads along a round profile. What is left open around `v` is closed by one polygon (the
 * corner patch), or, when it borders a single cut face, by that face itself.
 */
import {
  MeshEditError,
  addVertex,
  cloneMesh,
  dkey,
  ekey,
  faceNormal,
  next,
  outgoing,
  pos,
  prev,
  stars,
  topology,
  uvAt,
  type EditMesh,
  type Face,
} from './mesh'
import { selectedEdges, selectedVerts, type MeshSelection } from './select'
import { finish, type ToolResult } from './tool'
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from './vec'

export interface BevelParams {
  /** metres from the edge (or the vertex) to the new edges */
  width: number
  /** 1 to 8; vertex bevel takes 1 */
  segments?: number
}

type Uv = [number, number]

export function bevel(mesh: EditMesh, sel: MeshSelection, p: BevelParams): ToolResult {
  const width = p.width
  const segments = p.segments ?? 1
  if (!Number.isFinite(width) || width <= 0)
    throw new MeshEditError('params', 'width must be more than 0')
  if (!Number.isInteger(segments) || segments < 1 || segments > 8)
    throw new MeshEditError('params', 'segments must be a whole number from 1 to 8')
  const vertexMode = sel.mode === 'vertex'
  if (vertexMode && segments !== 1)
    throw new MeshEditError('params', 'a vertex bevel has one segment')

  const out = cloneMesh(mesh)
  const t = topology(mesh)
  const st = stars(t, mesh.positions.length / 3)
  const P = (i: number): Vec3 => pos(out, i)

  const chosen = new Set<number>()
  const involved = new Set<number>()
  if (vertexMode) for (const v of selectedVerts(mesh, sel)) involved.add(v)
  else
    for (const [a, b] of selectedEdges(mesh, sel)) {
      if (t.index.get(dkey(a, b)) === undefined || t.index.get(dkey(b, a)) === undefined)
        throw new MeshEditError(
          'selection',
          `edge ${a}-${b} has one face; bevel takes edges between two faces`,
        )
      chosen.add(ekey(a, b))
      involved.add(a)
      involved.add(b)
    }
  if (!involved.size) throw new MeshEditError('selection', 'nothing to bevel is selected')
  const isSel = (a: number, b: number) => chosen.has(ekey(a, b))
  const tooWide = () =>
    new MeshEditError('width', `the width ${width} is too large for the edges next to the bevel`)

  // distances asked for along unselected edges
  const demand = new Map<number, number[]>()
  for (const v of involved)
    for (const h of outgoing(st, v)) {
      const u = t.from[prev(t, h)]
      const b = t.to[h]
      const inSel = isSel(u, v)
      if (inSel === isSel(v, b)) continue
      const along = inSel ? b : u
      const across = inSel ? u : b
      const s = length(cross(normalize(sub(P(along), P(v))), normalize(sub(P(across), P(v)))))
      if (s < 1e-6) throw new MeshEditError('geometry', `two edges at vertex ${v} are parallel`)
      const list = demand.get(dkey(v, along))
      if (list) list.push(width / s)
      else demand.set(dkey(v, along), [width / s])
    }
  const slides = new Map<number, number>()
  const slide = (v: number, other: number): number => {
    const k = dkey(v, other)
    let id = slides.get(k)
    if (id !== undefined) return id
    const list = demand.get(k)
    const d = list ? list.reduce((a, b) => a + b, 0) / list.length : width
    const e = sub(P(other), P(v))
    const len = length(e)
    const shared = involved.has(other) && !isSel(v, other)
    if (d >= len * (shared ? 0.5 : 1) * (1 - 1e-6)) throw tooWide()
    id = addVertex(out, add(P(v), scale(e, d / len)))
    slides.set(k, id)
    return id
  }
  const miter = (h: number): number => {
    const v = t.from[h]
    const u = t.from[prev(t, h)]
    const b = t.to[h]
    const n = faceNormal(mesh, mesh.faces[t.face[h]])
    const i0 = cross(n, normalize(sub(P(v), P(u))))
    const i1 = cross(n, normalize(sub(P(b), P(v))))
    const den = Math.max(0.05, 1 + dot(i0, i1))
    const d = scale(add(i0, i1), width / den)
    if (length(d) >= Math.min(length(sub(P(u), P(v))), length(sub(P(b), P(v))))) throw tooWide()
    return addVertex(out, add(P(v), d))
  }

  // the points that replace each corner at an involved vertex
  const repl = new Map<number, number[]>()
  for (const v of involved)
    for (const h of outgoing(st, v)) {
      const u = t.from[prev(t, h)]
      const b = t.to[h]
      const inSel = isSel(u, v)
      const outSel = isSel(v, b)
      repl.set(
        h,
        inSel && outSel
          ? [miter(h)]
          : outSel
            ? [slide(v, u)]
            : inSel
              ? [slide(v, b)]
              : [slide(v, u), slide(v, b)],
      )
    }

  // round profiles, shared by the strips that end on the same two points
  const arcs = new Map<string, number[]>()
  const arc = (v: number, a: number, b: number, along: number): number[] => {
    const key = `${v}:${ekey(a, b)}`
    let ids = arcs.get(key)
    if (!ids) {
      const [x, y] = a < b ? [a, b] : [b, a]
      const px = P(x)
      const py = P(y)
      const d = normalize(sub(P(along), P(v)))
      const mid = scale(add(px, py), 0.5)
      const corner = add(P(v), scale(d, dot(sub(mid, P(v)), d)))
      const centre = sub(add(px, py), corner)
      ids = [x]
      for (let j = 1; j < segments; j++) {
        const th = ((j / segments) * Math.PI) / 2
        ids.push(
          addVertex(
            out,
            add(
              centre,
              add(scale(sub(px, centre), Math.cos(th)), scale(sub(py, centre), Math.sin(th))),
            ),
          ),
        )
      }
      ids.push(y)
      arcs.set(key, ids)
    }
    return ids[0] === a ? ids : ids.slice().reverse()
  }

  // the edges each vertex's patch must supply (each the reverse of an edge already used)
  interface Need {
    from: number
    to: number
    corner: number // the corner half-edge for a face cut, or -1 for a strip
  }
  const needs = new Map<number, Map<number, Need>>()
  const need = (v: number, from: number, to: number, corner: number) => {
    let m = needs.get(v)
    if (!m) needs.set(v, (m = new Map()))
    // an edge needed both ways is already shared by its two users
    if (m.delete(dkey(to, from))) return
    m.set(dkey(from, to), { from, to, corner })
  }
  for (const [h, list] of repl) if (list.length === 2) need(t.from[h], list[1], list[0], h)

  interface Strip {
    v: number[]
    /** the left and right faces (old ids) */
    fl: number
    fr: number
    /** the run's end points: left and right at the first vertex, left and right at the second */
    l1: number
    r1: number
    l2: number
    r2: number
    /** where this quad's two sides lie along the profile, 0 (left) to 1 (right) */
    t0: number
    t1: number
  }
  const strips: Strip[] = []
  for (const k of chosen) {
    const a = Math.floor(k / 67108864)
    const b = k % 67108864
    const hl = t.index.get(dkey(a, b))!
    const hr = t.index.get(dkey(b, a))!
    const xl1 = repl.get(hl)!.at(-1)!
    const yl2 = repl.get(next(t, hl))![0]
    const xr2 = repl.get(hr)!.at(-1)!
    const yr1 = repl.get(next(t, hr))![0]
    const a1 = arc(a, xl1, yr1, b)
    const a2 = arc(b, yl2, xr2, a)
    for (let j = 0; j < segments; j++) {
      strips.push({
        v: [a1[j], a1[j + 1], a2[j + 1], a2[j]],
        fl: t.face[hl],
        fr: t.face[hr],
        l1: xl1,
        r1: yr1,
        l2: yl2,
        r2: xr2,
        t0: j / segments,
        t1: (j + 1) / segments,
      })
      need(a, a1[j + 1], a1[j], -1)
      need(b, a2[j], a2[j + 1], -1)
    }
  }

  // close each vertex: one patch per cycle, or into the single face the cycle borders
  const boundaryVertex = (v: number) =>
    Array.from(outgoing(st, v)).some((h) => t.twin[h] < 0 || t.twin[prev(t, h)] < 0)
  const patches: { v: number[]; at: number }[] = []
  for (const v of involved) {
    const m = needs.get(v)
    if (!m || !m.size) continue
    const after = new Map<number, Need>()
    for (const n of m.values()) {
      if (after.has(n.from))
        throw new MeshEditError('geometry', `the bevel cannot close the corner at vertex ${v}`)
      after.set(n.from, n)
    }
    const done = new Set<Need>()
    for (const first of after.values()) {
      if (done.has(first)) continue
      const cycle: Need[] = []
      let n: Need | undefined = first
      while (n && !done.has(n)) {
        done.add(n)
        cycle.push(n)
        n = after.get(n.to)
      }
      if (n !== first) {
        if (!boundaryVertex(v))
          throw new MeshEditError('geometry', `the bevel cannot close the corner at vertex ${v}`)
        continue // an open fan: these edges stay on the boundary
      }
      const cuts = cycle.filter((x) => x.corner >= 0)
      if (cuts.length === 1) {
        // the cut face takes the profile: Y→X closes X→…→Y
        const i = cycle.indexOf(cuts[0])
        const path = [...cycle.slice(i + 1), ...cycle.slice(0, i)].map((x) => x.from)
        path.push(cuts[0].from)
        repl.set(cuts[0].corner, path)
      } else patches.push({ v: cycle.map((x) => x.from), at: outgoing(st, v)[0] })
    }
  }

  // assemble: changed faces keep their places, strips and patches follow
  const uvOf = new Map<number, Uv>()
  const faces: Face[] = mesh.faces.map((f, fi) => {
    let changed = false
    for (let k = 0; k < f.v.length; k++) if (repl.has(t.start[fi] + k)) changed = true
    if (!changed) return { v: f.v.slice(), uv: f.uv ? f.uv.slice() : null, m: f.m }
    const v: number[] = []
    const uv: number[] = []
    for (let k = 0; k < f.v.length; k++) {
      const list = repl.get(t.start[fi] + k)
      if (!list) {
        v.push(f.v[k])
        if (f.uv) uv.push(f.uv[2 * k], f.uv[2 * k + 1])
        continue
      }
      for (const id of list) {
        v.push(id)
        if (f.uv) {
          const c = uvAt(mesh, f, P(id))
          uv.push(...c)
          if (!uvOf.has(id)) uvOf.set(id, c)
        }
      }
    }
    return { v, uv: f.uv ? uv : null, m: f.m }
  })
  const made: number[] = []
  for (const s of strips) {
    made.push(faces.length)
    let uv: number[] | null = null
    if (out.hasUv) {
      const fl = mesh.faces[s.fl]
      const fr = mesh.faces[s.fr]
      const at = (l: number, r: number, w: number): number[] => {
        const ul = uvAt(mesh, fl, P(l))
        const ur = uvAt(mesh, fr, P(r))
        return [ul[0] + (ur[0] - ul[0]) * w, ul[1] + (ur[1] - ul[1]) * w]
      }
      uv = [
        ...at(s.l1, s.r1, s.t0),
        ...at(s.l1, s.r1, s.t1),
        ...at(s.l2, s.r2, s.t1),
        ...at(s.l2, s.r2, s.t0),
      ]
    }
    faces.push({ v: s.v, uv, m: mesh.faces[s.fl].m })
  }
  for (const pt of patches) {
    made.push(faces.length)
    faces.push({
      v: pt.v,
      uv: out.hasUv ? pt.v.flatMap((id) => uvOf.get(id) ?? [0, 0]) : null,
      m: mesh.faces[t.face[pt.at]].m,
    })
  }
  out.faces = faces
  return finish(out, { mode: 'face', faces: made }, 'the bevel')
}
