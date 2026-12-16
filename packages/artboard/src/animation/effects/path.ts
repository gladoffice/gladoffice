// SPDX-License-Identifier: Apache-2.0
// A motion path (docs/spec/editors.md, Motion paths): the element travels along its path
// from where earlier paths left it, eased over the whole run, and stays at the end.
import type { MotionEffect } from '../registry'

type Point = { x: number; y: number }

/**
 * An SVG arc from `p0` to `p1` as points after `p0` (SVG 1.1, F.6.5: endpoint to centre
 * parameters); radii too small are scaled up, a zero radius is a straight line.
 */
function arc(
  p0: Point,
  p1: Point,
  rx: number,
  ry: number,
  turn: number,
  large: boolean,
  sweep: boolean,
): Point[] {
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry || (p0.x === p1.x && p0.y === p1.y)) return [p1]
  const phi = (turn * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (p0.x - p1.x) / 2
  const dy = (p0.y - p1.y) / 2
  const x1 = cos * dx + sin * dy
  const y1 = -sin * dx + cos * dy
  const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (grow > 1) {
    rx *= Math.sqrt(grow)
    ry *= Math.sqrt(grow)
  }
  const top = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, top / den))
  const cx1 = (k * rx * y1) / ry
  const cy1 = (-k * ry * x1) / rx
  const cx = cos * cx1 - sin * cy1 + (p0.x + p1.x) / 2
  const cy = sin * cx1 + cos * cy1 + (p0.y + p1.y) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const ux = (x1 - cx1) / rx
  const uy = (y1 - cy1) / ry
  const t0 = angle(1, 0, ux, uy)
  let span = angle(ux, uy, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && span > 0) span -= 2 * Math.PI
  else if (sweep && span < 0) span += 2 * Math.PI
  const n = Math.max(4, Math.ceil(Math.abs(span) / (Math.PI / 24)))
  const out: Point[] = []
  for (let j = 1; j < n; j++) {
    const t = t0 + (span * j) / n
    const ex = rx * Math.cos(t)
    const ey = ry * Math.sin(t)
    out.push({ x: cx + cos * ex - sin * ey, y: cy + sin * ex + cos * ey })
  }
  out.push(p1)
  return out
}

/**
 * the path as polylines (curves and arcs flattened), one per subpath; M, L, H, V, C, S, Q,
 * T, A, Z, either case (S and T mirror the last control point, as SVG does)
 */
function polylines(d: string): Point[][] {
  const tokens = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []
  const lines: Point[][] = []
  let line: Point[] = []
  let at: Point = { x: 0, y: 0 }
  let start: Point = at
  let cmd = ''
  // the last cubic's (C, S) or quadratic's (Q, T) last control point, which S or T mirrors
  let ctrl: { kind: 'C' | 'Q'; at: Point } | null = null
  let i = 0
  const mirror = (kind: 'C' | 'Q') =>
    ctrl?.kind === kind ? { x: 2 * at.x - ctrl.at.x, y: 2 * at.y - ctrl.at.y } : at
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i]!)) cmd = tokens[i++]!
    const was = ctrl
    ctrl = null
    const rel = cmd === cmd.toLowerCase()
    const pt = (): Point => {
      const x = num()
      const y = num()
      return rel ? { x: at.x + x, y: at.y + y } : { x, y }
    }
    switch (cmd.toUpperCase()) {
      case 'M':
        if (line.length) lines.push(line)
        at = start = pt()
        line = [at]
        cmd = rel ? 'l' : 'L'
        break
      case 'L':
        at = pt()
        line.push(at)
        break
      case 'C':
      case 'S': {
        const p0 = at
        const smooth = cmd.toUpperCase() === 'S'
        ctrl = was
        const c1 = smooth ? mirror('C') : pt()
        const c2 = pt()
        const p3 = pt()
        for (let k = 1; k <= 24; k++) {
          const t = k / 24
          const u = 1 - t
          line.push({
            x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x,
            y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y,
          })
        }
        at = p3
        ctrl = { kind: 'C', at: c2 }
        break
      }
      case 'H':
        at = { x: rel ? at.x + num() : num(), y: at.y }
        line.push(at)
        break
      case 'V':
        at = { x: at.x, y: rel ? at.y + num() : num() }
        line.push(at)
        break
      case 'Q':
      case 'T': {
        const p0 = at
        const smooth = cmd.toUpperCase() === 'T'
        ctrl = was
        const c = smooth ? mirror('Q') : pt()
        const p2 = pt()
        for (let k = 1; k <= 16; k++) {
          const t = k / 16
          const u = 1 - t
          line.push({
            x: u * u * p0.x + 2 * u * t * c.x + t * t * p2.x,
            y: u * u * p0.y + 2 * u * t * c.y + t * t * p2.y,
          })
        }
        at = p2
        ctrl = { kind: 'Q', at: c }
        break
      }
      case 'A': {
        const rx = num()
        const ry = num()
        const turn = num()
        const large = num()
        const sweep = num()
        const end = pt()
        line.push(...arc(at, end, rx, ry, turn, !!large, !!sweep))
        at = end
        break
      }
      case 'Z':
        at = start
        line.push(at)
        break
      default:
        i++
    }
    if (Number.isNaN(at.x) || Number.isNaN(at.y)) return []
  }
  if (line.length) lines.push(line)
  return lines
}

const lineLength = (line: Point[]) => {
  let total = 0
  for (let k = 1; k < line.length; k++)
    total += Math.hypot(line[k]!.x - line[k - 1]!.x, line[k]!.y - line[k - 1]!.y)
  return total
}

/** the path's length: its pieces' lengths, without the jumps between them */
export const pathLength = (d: string): number =>
  polylines(d).reduce((sum, line) => sum + lineLength(line), 0)

/** how far apart, as a fraction of the run, a piece's end and the next one's start are */
const CUT = 1e-4

/**
 * `pathPoints` with each one's place along the length. Where one piece ends and the next
 * begins (a route broken at the map's edge) both points come CUT apart, so the element jumps
 * the gap instead of travelling across it; `cuts` are the indices of each pair's first.
 */
function pathFrames(d: string, n: number): { frames: { o: number; p: Point }[]; cuts: number[] } {
  const points = pathPoints(d, n)
  let frames = points.map((p, i) => ({ o: i / (points.length - 1), p }))
  const lines = polylines(d).filter((line) => line.length)
  const total = pathLength(d)
  if (lines.length < 2 || !total) return { frames, cuts: [] }
  let at = 0
  const pairs = lines.slice(1).map((line, i) => {
    at += lineLength(lines[i]!)
    const o = at / total
    return [
      { o: Math.max(0, o - CUT), p: lines[i]!.at(-1)! },
      { o, p: line[0]! },
    ]
  })
  frames = frames.filter((f) => pairs.every(([a, b]) => f.o <= a!.o - CUT || f.o >= b!.o + CUT))
  frames = [...frames, ...pairs.flat()].sort((a, b) => a.o - b.o)
  const firsts = new Set(pairs.map(([a]) => a))
  return { frames, cuts: frames.flatMap((f, i) => (firsts.has(f) ? [i] : [])) }
}

/**
 * `n + 1` points evenly spaced along the path's length (as the browser's
 * getPointAtLength gives them); a path that cannot be read goes straight to its last pair.
 */
export function pathPoints(d: string, n = 32): Point[] {
  const lines = polylines(d)
  const pts = lines.flat()
  // a piece's first point: a move, which adds no length
  const jumps = new Set<number>()
  let at = 0
  for (const line of lines) {
    if (at) jumps.add(at)
    at += line.length
  }
  if (pts.length < 2) {
    const nums = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number)
    return [
      { x: 0, y: 0 },
      { x: nums[nums.length - 2] ?? 0, y: nums[nums.length - 1] ?? 0 },
    ]
  }
  const lengths = [0]
  for (let k = 1; k < pts.length; k++)
    lengths.push(
      lengths[k - 1]! +
        (jumps.has(k) ? 0 : Math.hypot(pts[k]!.x - pts[k - 1]!.x, pts[k]!.y - pts[k - 1]!.y)),
    )
  const total = lengths.at(-1)!
  const out: Point[] = []
  let k = 1
  for (let j = 0; j <= n; j++) {
    const want = (total * j) / n
    while (k < pts.length - 1 && lengths[k]! < want) k++
    const a = pts[k - 1]!
    const b = pts[k]!
    const span = lengths[k]! - lengths[k - 1]!
    const f = span > 0 ? Math.min(1, Math.max(0, (want - lengths[k - 1]!) / span)) : 1
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
  }
  return out
}

const round = (n: number) => Math.round(n * 1000) / 1000

/**
 * the heading at each point in degrees (from the point before to the point after; at the
 * ends the one neighbour), unwrapped so a loop turns on; a point that does not move keeps
 * the heading before it (docs/spec/motion/custom-motion-extras.md, 12.4)
 */
export function headings(points: readonly Point[]): number[] {
  const out: number[] = []
  let last: number | undefined
  points.forEach((_, i) => {
    const a = points[Math.max(0, i - 1)]!
    const b = points[Math.min(points.length - 1, i + 1)]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    if (Math.hypot(dx, dy) > 1e-9) {
      const h = (Math.atan2(dy, dx) * 180) / Math.PI
      last = last === undefined ? h : last + ((((h - last) % 360) + 540) % 360) - 180
    }
    out.push(last ?? 0)
  })
  return out
}

export const path: MotionEffect = {
  id: 'path',
  kind: 'path',
  duration: 2000,
  easing: 'ease-in-out',
  curve: true,
  holds: true,
  keyframes: ({ path: d, at = { x: 0, y: 0 }, params }) => {
    const { frames, cuts } = pathFrames(d || 'M0 0', 32)
    // `orient`: it turns along the path, less the way the drawing faces at rest (custom-motion-extras.md 12.4)
    const facing = typeof params.facing === 'number' ? params.facing : 0
    const turn = params.orient === true ? headings(frames.map((f) => f.p)) : null
    // across a jump the heading is the piece's own on each side
    for (const i of turn ? cuts : []) {
      turn![i] = turn![i - 1] ?? turn![i]!
      turn![i + 1] = turn![i + 2] ?? turn![i + 1]!
    }
    return frames.map(({ o, p }, i) => ({
      o,
      x: round(at.x + p.x),
      y: round(at.y + p.y),
      ...(turn ? { rotate: round(turn[i]! - facing) } : {}),
    }))
  },
  reduced: 'final',
  pptx: { effect: 'motionPath' },
  video: 'exact',
}
