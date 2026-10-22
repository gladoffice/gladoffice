// SPDX-License-Identifier: Apache-2.0
// A motion path (docs/spec/editors.md, Motion paths): the element travels along its path
// from where earlier paths left it, eased over the whole run, and stays at the end.
import type { MotionEffect } from '../registry'

type Point = { x: number; y: number }

/**
 * the path as polylines (curves flattened), one per subpath; M, L, H, V, C, Q, Z, either
 * case (an arc, A, goes straight to its end)
 */
function polylines(d: string): Point[][] {
  const tokens = d.match(/[MLHVCQAZmlhvcqaz]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []
  const lines: Point[][] = []
  let line: Point[] = []
  let at: Point = { x: 0, y: 0 }
  let start: Point = at
  let cmd = ''
  let i = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i]!)) cmd = tokens[i++]!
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
      case 'C': {
        const p0 = at
        const c1 = pt()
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
      case 'Q': {
        const p0 = at
        const c = pt()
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
        break
      }
      case 'A':
        i += 5
        at = pt()
        line.push(at)
        break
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

/** the path's length: its pieces' lengths, without the jumps between them */
export function pathLength(d: string): number {
  let total = 0
  for (const line of polylines(d))
    for (let k = 1; k < line.length; k++)
      total += Math.hypot(line[k]!.x - line[k - 1]!.x, line[k]!.y - line[k - 1]!.y)
  return total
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

export const path: MotionEffect = {
  id: 'path',
  kind: 'path',
  duration: 2000,
  easing: 'ease-in-out',
  curve: true,
  holds: true,
  keyframes: ({ path: d, at = { x: 0, y: 0 } }) => {
    const points = pathPoints(d || 'M0 0')
    return points.map((p, i) => ({
      o: i / (points.length - 1),
      x: round(at.x + p.x),
      y: round(at.y + p.y),
    }))
  },
  reduced: 'final',
  pptx: { effect: 'motionPath' },
  video: 'exact',
}
