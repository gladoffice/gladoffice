// SPDX-License-Identifier: Apache-2.0
// SVG path data as absolute commands (M, L, C, Q, Z; arcs become cubic curves), and the
// vertex editing of Edit Points on them (docs/spec/editors.md, Context menus).

/** one absolute command: M and L take a point, Q two, C three; Z none */
export interface PathCommand {
  op: 'M' | 'L' | 'C' | 'Q' | 'Z'
  pts: number[]
}

type Point = [number, number]

const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

function tokens(d: string): { op: string; args: number[] }[] {
  const out: { op: string; args: number[] }[] = []
  for (const [, op, rest] of d.matchAll(/([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g)) {
    out.push({ op: op!, args: (rest!.match(NUMBER) ?? []).map(Number) })
  }
  return out
}

/** One arc (SVG endpoint form) as cubic curves of at most 90° each. */
function arcToCubics(
  from: Point,
  rx: number,
  ry: number,
  rotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  to: Point,
): number[][] {
  if (rx === 0 || ry === 0) return [[...from, ...to, ...to]]
  const phi = (rotationDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (from[0] - to[0]) / 2
  const dy = (from[1] - to[1]) / 2
  const x1 = cos * dx + sin * dy
  const y1 = -sin * dx + cos * dy
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = largeArc === sweep ? -1 : 1
  const factor =
    sign *
    Math.sqrt(
      Math.max(
        0,
        (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) /
          (rx * rx * y1 * y1 + ry * ry * x1 * x1),
      ),
    )
  const cx1 = (factor * rx * y1) / ry
  const cy1 = (-factor * ry * x1) / rx
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2)))
  const step = delta / segments
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (t: number): Point => [
    cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
  ]
  const tangent = (t: number): Point => [
    -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos,
  ]
  const curves: number[][] = []
  for (let i = 0; i < segments; i++) {
    const t0 = start + i * step
    const t1 = t0 + step
    const p0 = point(t0)
    const p1 = i === segments - 1 ? to : point(t1)
    const d0 = tangent(t0)
    const d1 = tangent(t1)
    curves.push([
      p0[0] + k * d0[0],
      p0[1] + k * d0[1],
      p1[0] - k * d1[0],
      p1[1] - k * d1[1],
      p1[0],
      p1[1],
    ])
  }
  return curves
}

/** Absolute commands in viewBox units. */
export function absoluteCommands(d: string): PathCommand[] {
  const cmds: PathCommand[] = []
  let current: Point = [0, 0]
  let start: Point = [0, 0]
  // the last control point, for S and T
  let lastCubic: Point | null = null
  let lastQuad: Point | null = null
  for (const { op, args } of tokens(d)) {
    const rel = op === op.toLowerCase() && op !== 'z' && op !== 'Z'
    const at = (x: number, y: number): Point => (rel ? [current[0] + x, current[1] + y] : [x, y])
    const upper = op.toUpperCase()
    if (upper === 'Z') {
      cmds.push({ op: 'Z', pts: [] })
      current = start
      lastCubic = lastQuad = null
      continue
    }
    const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }[upper]!
    for (let i = 0; i + size <= args.length; i += size) {
      const a = args.slice(i, i + size)
      let cubic: Point | null = null
      let quad: Point | null = null
      if (upper === 'M') {
        current = at(a[0]!, a[1]!)
        // further pairs after M are line-tos
        cmds.push({ op: i === 0 ? 'M' : 'L', pts: [...current] })
        if (i === 0) start = current
      } else if (upper === 'L' || upper === 'H' || upper === 'V') {
        const target: Point =
          upper === 'L'
            ? at(a[0]!, a[1]!)
            : upper === 'H'
              ? [rel ? current[0] + a[0]! : a[0]!, current[1]]
              : [current[0], rel ? current[1] + a[0]! : a[0]!]
        current = target
        cmds.push({ op: 'L', pts: [...current] })
      } else if (upper === 'C' || upper === 'S') {
        const c1: Point =
          upper === 'C'
            ? at(a[0]!, a[1]!)
            : lastCubic
              ? [2 * current[0] - lastCubic[0], 2 * current[1] - lastCubic[1]]
              : current
        const c2 = upper === 'C' ? at(a[2]!, a[3]!) : at(a[0]!, a[1]!)
        const end = upper === 'C' ? at(a[4]!, a[5]!) : at(a[2]!, a[3]!)
        cmds.push({ op: 'C', pts: [...c1, ...c2, ...end] })
        cubic = c2
        current = end
      } else if (upper === 'Q' || upper === 'T') {
        const control: Point =
          upper === 'Q'
            ? at(a[0]!, a[1]!)
            : lastQuad
              ? [2 * current[0] - lastQuad[0], 2 * current[1] - lastQuad[1]]
              : current
        const end = upper === 'Q' ? at(a[2]!, a[3]!) : at(a[0]!, a[1]!)
        cmds.push({ op: 'Q', pts: [...control, ...end] })
        quad = control
        current = end
      } else {
        const end = at(a[5]!, a[6]!)
        for (const pts of arcToCubics(current, a[0]!, a[1]!, a[2]!, !!a[3], !!a[4], end))
          cmds.push({ op: 'C', pts })
        current = end
      }
      lastCubic = cubic
      lastQuad = quad
    }
  }
  return cmds
}

const short = (n: number) => String(Math.round(n * 1000) / 1000)

/** Absolute commands as path data. */
export function commandsPath(cmds: PathCommand[]): string {
  return cmds.map((c) => c.op + c.pts.map(short).join(' ')).join('')
}

/** The path's vertices (the end point of every command but Z), by command index. */
export function pathVertices(cmds: PathCommand[]): { index: number; x: number; y: number }[] {
  return cmds.flatMap((c, index) =>
    c.op === 'Z' ? [] : [{ index, x: c.pts[c.pts.length - 2]!, y: c.pts[c.pts.length - 1]! }],
  )
}

/**
 * Move the vertex of command `index` to (x, y). The curve handles that touch it (the
 * second handle of its own curve, the first of the curve after it) move with it, and a
 * subpath's start drags the end that closes onto it, as PowerPoint's Edit Points does.
 */
export function moveVertex(
  cmds: PathCommand[],
  index: number,
  x: number,
  y: number,
): PathCommand[] {
  const out = cmds.map((c) => ({ op: c.op, pts: [...c.pts] }))
  const at = out[index]
  if (!at || at.op === 'Z') return out
  const n = at.pts.length
  const dx = x - at.pts[n - 2]!
  const dy = y - at.pts[n - 1]!
  const shift = (c: PathCommand | undefined, i: number) => {
    if (!c) return
    c.pts[i] = c.pts[i]! + dx
    c.pts[i + 1] = c.pts[i + 1]! + dy
  }
  shift(at, n - 2)
  if (at.op === 'C') shift(at, 2)
  const next = out[index + 1]
  if (next?.op === 'C') shift(next, 0)
  if (at.op === 'M') {
    // the last command of a closed subpath ends where it starts
    let end = index + 1
    while (end < out.length && out[end]!.op !== 'M' && out[end]!.op !== 'Z') end++
    const last = out[end - 1]
    if (out[end]?.op === 'Z' && last && end - 1 !== index) {
      const m = last.pts.length
      if (
        Math.abs(last.pts[m - 2]! - (x - dx)) < 1e-6 &&
        Math.abs(last.pts[m - 1]! - (y - dy)) < 1e-6
      ) {
        shift(last, m - 2)
        if (last.op === 'C') shift(last, 2)
      }
    }
  }
  return out
}

const ARITY: Record<string, number> = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 }

/** scale an SVG path by (sx, sy); arcs scale their radii and keep rotation and flags */
/**
 * A path's pieces (subpaths), each its own path data; the whole path when a piece starts
 * with a relative move (it would need the pieces before it).
 */
export function splitSubpaths(d: string): string[] {
  const t = d.trim()
  if (/m/.test(t.slice(1))) return [t]
  return t
    .split(/(?=M)/)
    .map((x) => x.trim())
    .filter(Boolean)
}

export function scalePath(d: string, sx: number, sy: number): string {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
  let out = ''
  let cmd = ''
  let args: number[] = []
  const flush = () => {
    const lower = cmd.toLowerCase()
    const k = ARITY[lower] ?? 0
    const parts: string[] = []
    for (let i = 0; i < args.length; i++) {
      const j = k ? i % k : 0
      let v = args[i]
      if (lower === 'h') v *= sx
      else if (lower === 'v') v *= sy
      else if (lower === 'a') {
        if (j === 0 || j === 5) v *= sx
        else if (j === 1 || j === 6) v *= sy
      } else v *= j % 2 === 0 ? sx : sy
      parts.push(String(Math.round(v * 100) / 100))
    }
    out += cmd + parts.join(' ')
  }
  for (const t of tokens) {
    if (/^[a-zA-Z]$/.test(t)) {
      if (cmd) flush()
      cmd = t
      args = []
    } else args.push(parseFloat(t))
  }
  if (cmd) flush()
  return out
}
