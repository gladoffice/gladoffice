// SPDX-License-Identifier: Apache-2.0
// Pieces of one path (docs/spec/svg-asset-library.md, 13): every renderer fills a path as SVG
// does (nonzero), so two pieces that overlap and run opposite ways leave their overlap empty.
// A generator that joins separate shapes of one colour into one path makes such holes.
import { flatten, signedArea } from './drawnPath'
import { absoluteCommands, commandsPath } from './pathCommands'
import { polyHas, type Pt } from './polygon'

type PathCommand = ReturnType<typeof absoluteCommands>[number]

/** one piece (M to the next M) drawn the other way round: same edges, reversed */
function reversed(piece: PathCommand[]): PathCommand[] {
  const drawn = piece.filter((c) => c.op !== 'Z')
  const ends = drawn.map((c) => c.pts.slice(-2))
  const out: PathCommand[] = [{ op: 'M', pts: ends[ends.length - 1]! }]
  for (let k = drawn.length - 1; k > 0; k--) {
    const { op, pts } = drawn[k]!
    const to = ends[k - 1]!
    if (op === 'C') out.push({ op, pts: [...pts.slice(2, 4), ...pts.slice(0, 2), ...to] })
    else if (op === 'Q') out.push({ op, pts: [...pts.slice(0, 2), ...to] })
    else out.push({ op: 'L', pts: to })
  }
  if (drawn.length < piece.length) out.push({ op: 'Z', pts: [] })
  return out
}

/**
 * The path with every piece followed by itself drawn backwards: a nonzero fill leaves it empty,
 * so a line that is only drawn can stand in one path with an area that is filled.
 */
export function thereAndBack(d: string): string {
  return commandsPath(piecesOf(d).flatMap((piece) => [...piece, ...reversed(piece)]))
}

function piecesOf(d: string): PathCommand[][] {
  const pieces: PathCommand[][] = []
  for (const c of absoluteCommands(d)) {
    if (c.op === 'M' || !pieces.length) pieces.push([])
    pieces[pieces.length - 1]!.push(c)
  }
  return pieces
}

const segmentsCross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const side = (p: Pt, q: Pt, r: Pt) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

/** whether two outlines share area: a corner of one inside the other, or crossing edges */
function overlap(a: Pt[], b: Pt[]): boolean {
  if (a.some((p) => polyHas(b, p, 0)) || b.some((p) => polyHas(a, p, 0))) return true
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      if (segmentsCross(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true
  return false
}

/**
 * The path with every piece that lies inside no other piece and overlaps another such piece
 * turned the way the largest of the overlapping pieces runs, so a nonzero fill draws them as
 * one; a piece inside another turns with it, so a ring stays a ring. The path as it was
 * when nothing turns, or when it fills even-odd.
 */
export function unitedWinding(d: string, fillRule?: 'evenodd'): string {
  if (fillRule === 'evenodd') return d
  const pieces = piecesOf(d)
  if (pieces.length < 2) return d
  const outlines = pieces.map((p): Pt[] => {
    const poly = flatten(commandsPath(p))[0]
    return poly ? poly.x.map((x, i): Pt => [x, poly.y[i]!]) : []
  })
  const areas = outlines.map((o) => signedArea(o.flat()))
  // nothing turns when every piece runs the same way
  if (!areas.some((a) => a > 0) || !areas.some((a) => a < 0)) return d
  const n = pieces.length
  // each outline's box: pieces whose boxes do not meet are never compared point by point
  const [x0, y0, x1, y1] = [0, 1, 2, 3].map(() => new Float64Array(n))
  outlines.forEach((o, i) => {
    x0[i] = y0[i] = Infinity
    x1[i] = y1[i] = -Infinity
    for (const [x, y] of o) {
      x0[i] = Math.min(x0[i]!, x)
      y0[i] = Math.min(y0[i]!, y)
      x1[i] = Math.max(x1[i]!, x)
      y1[i] = Math.max(y1[i]!, y)
    }
  })
  const meet = (i: number, j: number) =>
    x0[i]! <= x1[j]! && x0[j]! <= x1[i]! && y0[i]! <= y1[j]! && y0[j]! <= y1[i]!
  const inside = (i: number, j: number) =>
    i !== j &&
    x0[i]! >= x0[j]! &&
    x1[i]! <= x1[j]! &&
    y0[i]! >= y0[j]! &&
    y1[i]! <= y1[j]! &&
    outlines[i]!.length > 2 &&
    outlines[j]!.length > 2 &&
    Math.abs(areas[i]!) <= Math.abs(areas[j]!) &&
    outlines[i]!.every((p) => polyHas(outlines[j]!, p, 0))
  const holder = Array.from({ length: n }, (_, i) => outlines.findIndex((_, j) => inside(i, j)))
  const top = [...Array(n).keys()].filter((i) => holder[i] === -1 && Math.abs(areas[i]!) > 0)
  // groups of top-level pieces that overlap (union-find)
  const root = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)))
  for (let a = 0; a < top.length; a++)
    for (let b = a + 1; b < top.length; b++) {
      const [i, j] = [top[a]!, top[b]!]
      if (meet(i, j) && find(i) !== find(j) && overlap(outlines[i]!, outlines[j]!))
        root[find(i)] = find(j)
    }
  const largest = new Map<number, number>()
  for (const i of top) {
    const r = find(i)
    const best = largest.get(r)
    if (best === undefined || Math.abs(areas[i]!) > Math.abs(areas[best]!)) largest.set(r, i)
  }
  const turn = new Set<number>()
  for (const i of top) {
    if (Math.sign(areas[i]!) === Math.sign(areas[largest.get(find(i))!]!)) continue
    turn.add(i)
    // the pieces inside it, at any depth
    for (let j = 0; j < n; j++)
      for (let k = holder[j]!; k !== -1; k = holder[k]!) if (k === i) turn.add(j)
  }
  if (!turn.size) return d
  return commandsPath(pieces.flatMap((p, i) => (turn.has(i) ? reversed(p) : p)))
}
