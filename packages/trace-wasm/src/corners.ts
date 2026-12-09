// SPDX-License-Identifier: Apache-2.0
// Sharp corners after the curve tracer (docs/spec/svg-editor.md, Trace image): the
// tracer's curve fitting folds a glyph's right-angle corner into the curves on either side of
// it, so the corner comes out a little round. Where two straight sides meet at about a right
// angle, this puts the corner back where the sides cross.
import type { SubPath } from './types'

type Point = { x: number; y: number }
interface Segment {
  from: Point
  c1: Point
  c2: Point
  to: Point
  line: boolean
}

/** a turn between these many degrees is a corner the tracer may have rounded */
const TURN = [75, 105]
/** a side is straight where its curve stays this close (px) to the side's line */
const STRAIGHT = 0.6
/** the corner moves at most this far (px), and at most this share of either side's length */
const REACH = 1.5
const SHARE = 1 / 3
/** an outline smaller than this (px) both ways keeps its curves */
const DOT = 6

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const length = (a: Point) => Math.hypot(a.x, a.y)
const unit = (a: Point): Point => {
  const l = length(a)
  return { x: a.x / l, y: a.y / l }
}
const along = (p: Point, d: Point, t: number): Point => ({ x: p.x + d.x * t, y: p.y + d.y * t })

function at(s: Segment, t: number): Point {
  const u = 1 - t
  const f = (a: number, b: number, c: number, d: number) =>
    u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d
  return { x: f(s.from.x, s.c1.x, s.c2.x, s.to.x), y: f(s.from.y, s.c1.y, s.c2.y, s.to.y) }
}

/** the first direction among the candidates that is not a point */
const direction = (...candidates: Point[]) => {
  const d = candidates.find((c) => length(c) > 1e-6)
  return d ? unit(d) : undefined
}

/** whether the curve's points for t in [t0, t1] stay on the line through `p` along `d` */
function straightAlong(s: Segment, p: Point, d: Point, t0: number, t1: number): boolean {
  for (let i = 0; i <= 8; i++) {
    const q = sub(at(s, t0 + ((t1 - t0) * i) / 8), p)
    if (Math.abs(q.x * d.y - q.y * d.x) > STRAIGHT) return false
  }
  return true
}

/** where the lines through `a` along `da` and through `b` along `db` cross */
function cross(a: Point, da: Point, b: Point, db: Point): Point | undefined {
  const det = da.x * db.y - da.y * db.x
  if (Math.abs(det) < 1e-9) return undefined
  const t = ((b.x - a.x) * db.y - (b.y - a.y) * db.x) / det
  return along(a, da, t)
}

/** a side's line: a point on it and its direction */
interface Side {
  p: Point
  d: Point
}

/**
 * The side a segment draws, through its far end: along its chord when the whole segment is
 * straight and long (a side whose other end the tracer rounded too), else along its direction
 * where it leaves its start (`end` false) or reaches its end.
 */
function side(s: Segment, end: boolean): Side | undefined {
  const p = end ? s.to : s.from
  const chord = direction(sub(s.to, s.from))
  // a short segment may be the rounded part itself, whose chord is no side
  const long = length(sub(s.to, s.from)) >= 4 * REACH
  const d = end
    ? direction(sub(s.to, s.c2), sub(s.to, s.c1), sub(s.to, s.from))
    : direction(sub(s.c1, s.from), sub(s.c2, s.from), sub(s.to, s.from))
  const [t0, t1] = end ? [0.5, 1] : [0, 0.5]
  if (d && straightAlong(s, p, d, t0, t1)) return { p, d }
  if (chord && long && straightAlong(s, s.from, chord, 0, 1)) return { p, d: chord }
  return d && { p, d }
}

/**
 * Where side `a` (before the corner) and side `b` (after it) cross, when they turn about a
 * right angle there and the outline passes within a short reach of it (`near`, the outline
 * point nearest the crossing as the tracer drew it).
 */
function crossing(a: Side, b: Side, near: Point) {
  const turn = (Math.acos(Math.max(-1, Math.min(1, a.d.x * b.d.x + a.d.y * b.d.y))) * 180) / Math.PI
  if (turn < TURN[0]! || turn > TURN[1]!) return undefined
  const k = cross(a.p, a.d, b.p, b.d)
  if (!k) return undefined
  const moved = length(sub(k, near))
  // a small round shape (a dot, a short arc) turns as much, but over a short distance
  if (moved > REACH || moved > SHARE * length(sub(k, a.p)) || moved > SHARE * length(sub(b.p, k)))
    return undefined
  return { k, moved }
}

/** The corner the tracer rounded where `a` meets `b`, or none. */
function cornerAt(a: Segment, b: Segment): Point | undefined {
  const sa = side(a, false)
  const sb = side(b, true)
  if (!sa || !sb) return undefined
  const found = crossing(sa, sb, a.to)
  if (!found || found.moved < 0.05) return undefined
  // each side straight up to its half next to the corner
  if (!straightAlong(a, sa.p, sa.d, 0, 0.5) || !straightAlong(b, sb.p, sb.d, 0.5, 1))
    return undefined
  return found.k
}

/** The corner one curve rounded within itself (it starts on one side and ends on the other), or none. */
function cornerWithin(s: Segment): Point | undefined {
  if (s.line) return undefined
  const da = direction(sub(s.c1, s.from), sub(s.c2, s.from))
  const db = direction(sub(s.to, s.c2), sub(s.to, s.c1))
  if (!da || !db) return undefined
  const found = crossing({ p: s.from, d: da }, { p: s.to, d: db }, at(s, 0.5))
  if (!found) return undefined
  if (!straightAlong(s, s.from, da, 0, 0.25) || !straightAlong(s, s.to, db, 0.75, 1))
    return undefined
  return found.k
}

/** A closed outline with the corners the tracer rounded made sharp; any other path as it is. */
export function sharpenCorners(path: SubPath): SubPath {
  const move = path[0]
  if (move?.type !== 'M' || path.at(-1)?.type !== 'Z') return path
  const segments: Segment[] = []
  let from: Point = { x: move.x, y: move.y }
  for (const cmd of path.slice(1, -1)) {
    if (cmd.type === 'L') {
      const to = { x: cmd.x, y: cmd.y }
      segments.push({ from, c1: from, c2: to, to, line: true })
      from = to
    } else if (cmd.type === 'C') {
      const to = { x: cmd.x, y: cmd.y }
      const c1 = { x: cmd.x1, y: cmd.y1 }
      const c2 = { x: cmd.x2, y: cmd.y2 }
      segments.push({ from, c1, c2, to, line: false })
      from = to
    } else return path
  }
  if (length(sub(from, { x: move.x, y: move.y })) > 1e-6)
    segments.push({ from, c1: from, c2: move, to: { x: move.x, y: move.y }, line: true })
  if (segments.length < 2) return path
  // a dot: the tracer's uneven fit of a few pixels' circle can pass for a rounded corner
  const xs = segments.map((s) => s.from.x)
  const ys = segments.map((s) => s.from.y)
  const small = Math.max(...xs) - Math.min(...xs) < DOT && Math.max(...ys) - Math.min(...ys) < DOT
  if (small) return path
  // a curve that rounds a corner on its own becomes the two sides
  const split = segments.flatMap((s): Segment[] => {
    const k = cornerWithin(s)
    return k
      ? [
          { from: s.from, c1: s.from, c2: k, to: k, line: true },
          { from: k, c1: k, c2: s.to, to: s.to, line: true },
        ]
      : [s]
  })
  // every corner between two curves found before any of them moves
  const corners = split.map((s, i) => cornerAt(s, split[(i + 1) % split.length]!))
  if (split.length === segments.length && !corners.some(Boolean)) return path
  const sharp = split.map((s) => ({ ...s }))
  corners.forEach((k, i) => {
    if (!k) return
    const j = (i + 1) % sharp.length
    // read from the segments as traced, so the result does not depend on where the outline starts
    const [a, b] = [split[i]!, split[j]!]
    // the handles keep their lengths and lie along the sides, so the sides stay straight
    const da = unit(sub(k, a.from))
    const db = unit(sub(b.to, k))
    sharp[i]!.c2 = a.line ? k : along(k, da, -length(sub(a.to, a.c2)))
    sharp[i]!.to = k
    sharp[j]!.c1 = b.line ? k : along(k, db, length(sub(b.c1, b.from)))
    sharp[j]!.from = k
  })
  const out: SubPath = [{ type: 'M', x: sharp[0]!.from.x, y: sharp[0]!.from.y }]
  for (const s of sharp)
    out.push(
      s.line
        ? { type: 'L', x: s.to.x, y: s.to.y }
        : { type: 'C', x1: s.c1.x, y1: s.c1.y, x2: s.c2.x, y2: s.c2.y, x: s.to.x, y: s.to.y },
    )
  out.push({ type: 'Z' })
  return out
}
