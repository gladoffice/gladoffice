// SPDX-License-Identifier: Apache-2.0
// An SVG path in the shape library's 0 0 100 100 viewBox → PowerPoint custom geometry
// (absolute M/L/C/Q/Z in the shape's own EMU space). Arcs become cubic curves.
import type { CustGeomPath, CustGeomPathCmd } from '@gladoffice/pptx-engine/custgeom'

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
export function absoluteCommands(d: string): CustGeomPathCmd[] {
  const cmds: CustGeomPathCmd[] = []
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

/** The path scaled from the 0–100 viewBox to a `w` × `h` shape (EMU). */
export function pathToCustGeom(d: string, w: number, h: number): CustGeomPath {
  const sx = w / 100
  const sy = h / 100
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    w,
    h,
    cmds: absoluteCommands(d).map((c) => ({
      op: c.op,
      pts: c.pts.map((v, i) => round(i % 2 ? v * sy : v * sx)),
    })),
  }
}

const short = (n: number) => String(Math.round(n * 1000) / 1000)

/**
 * A path drawn in a `w` × `h` box (px) as a shape path in the 0 0 100 100 viewBox:
 * absolute M/L/C/Q/Z (arcs become cubics), so it stretches with the shape.
 */
export function viewBoxPath(d: string, w: number, h: number): string {
  const sx = 100 / Math.max(w, 1e-6)
  const sy = 100 / Math.max(h, 1e-6)
  return absoluteCommands(d)
    .map((c) => c.op + c.pts.map((v, i) => short(i % 2 ? v * sy : v * sx)).join(' '))
    .join('')
}

/** A closed polygon (`x0, y0, x1, y1…` in a `w` × `h` box) as a shape path. */
export function polygonPath(points: number[], w: number, h: number): string {
  const xy = (i: number) => `${short((points[i]! * 100) / w)} ${short((points[i + 1]! * 100) / h)}`
  let d = `M${xy(0)}`
  for (let i = 2; i + 1 < points.length; i += 2) d += `L${xy(i)}`
  return `${d}Z`
}

/** A rectangle with corner radius `r` (px) in a `w` × `h` box, as a shape path. */
export function roundRectPath(r: number, w: number, h: number): string {
  const rx = short((Math.min(r, w / 2) * 100) / w)
  const ry = short((Math.min(r, h / 2) * 100) / h)
  const x2 = short(100 - Number(rx))
  const y2 = short(100 - Number(ry))
  return (
    `M${rx} 0H${x2}A${rx} ${ry} 0 0 1 100 ${ry}V${y2}A${rx} ${ry} 0 0 1 ${x2} 100` +
    `H${rx}A${rx} ${ry} 0 0 1 0 ${y2}V${ry}A${rx} ${ry} 0 0 1 ${rx} 0Z`
  )
}
