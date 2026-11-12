// SPDX-License-Identifier: Apache-2.0
/**
 * Paths in drawing units (docs/spec/viewers.md, CAD drawing): lines and cubic Béziers only,
 * so every curve (arcs, bulges, ellipses) survives the affine transforms of nested blocks
 * exactly and writes the same to SVG, PDF and a canvas.
 */

/** an affine map: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Matrix = readonly [number, number, number, number, number, number]

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** `outer` after `inner`: the map that applies `inner` first */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer
  const [A, B, C, D, E, F] = inner
  return [
    a * A + c * B,
    b * A + d * B,
    a * C + c * D,
    b * C + d * D,
    a * E + c * F + e,
    b * E + d * F + f,
  ]
}

export const translate = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y]
export const scale = (x: number, y: number): Matrix => [x, 0, 0, y, 0, 0]
export function rotate(radians: number): Matrix {
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return [cos, sin, -sin, cos, 0, 0]
}

/** Path commands in a flat list: M x y, L x y, C x1 y1 x2 y2 x y, Z */
export const MOVE = 0
export const LINE = 1
export const CURVE = 2
export const CLOSE = 3

type Join = 'move' | 'line' | 'none'

/** Builds a path in local coordinates, writing it through `matrix`. */
export class PathBuilder {
  readonly data: number[] = []
  constructor(readonly matrix: Matrix = IDENTITY) {}

  private point(x: number, y: number) {
    const [a, b, c, d, e, f] = this.matrix
    this.data.push(a * x + c * y + e, b * x + d * y + f)
  }
  moveTo(x: number, y: number): void {
    this.data.push(MOVE)
    this.point(x, y)
  }
  lineTo(x: number, y: number): void {
    this.data.push(LINE)
    this.point(x, y)
  }
  curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
    this.data.push(CURVE)
    this.point(x1, y1)
    this.point(x2, y2)
    this.point(x, y)
  }
  close(): void {
    this.data.push(CLOSE)
  }

  /**
   * The elliptical arc c + u·cos t + v·sin t for t from `start` through `sweep` (radians;
   * negative turns clockwise), as Béziers of at most 90°. `join` says how it meets the path:
   * a new subpath, a line from where the path is, or nothing (the path is at its start).
   */
  ellipse(
    cx: number,
    cy: number,
    ux: number,
    uy: number,
    vx: number,
    vy: number,
    start: number,
    sweep: number,
    join: Join = 'move',
  ): void {
    const at = (cos: number, sin: number): [number, number] => [
      cx + ux * cos + vx * sin,
      cy + uy * cos + vy * sin,
    ]
    const parts = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9))
    const step = sweep / parts
    const k = (4 / 3) * Math.tan(step / 4)
    let a = start
    const [x0, y0] = at(Math.cos(a), Math.sin(a))
    if (join === 'move') this.moveTo(x0, y0)
    else if (join === 'line') this.lineTo(x0, y0)
    for (let i = 0; i < parts; i++) {
      const b = a + step
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const cb = Math.cos(b)
      const sb = Math.sin(b)
      const [x1, y1] = at(ca - k * sa, sa + k * ca)
      const [x2, y2] = at(cb + k * sb, sb - k * cb)
      const [x3, y3] = at(cb, sb)
      this.curveTo(x1, y1, x2, y2, x3, y3)
      a = b
    }
  }

  /** a circular arc from `start` through `sweep`, radians */
  arc(cx: number, cy: number, r: number, start: number, sweep: number, join: Join = 'move'): void {
    this.ellipse(cx, cy, r, 0, 0, r, start, sweep, join)
  }

  /**
   * The segment of a polyline from the current point (x0, y0) to (x1, y1): straight, or with
   * a bulge (the tangent of a quarter of the arc's angle; positive turns counterclockwise).
   */
  bulgeTo(x0: number, y0: number, x1: number, y1: number, bulge: number): void {
    if (!bulge || (x0 === x1 && y0 === y1)) {
      this.lineTo(x1, y1)
      return
    }
    const angle = 4 * Math.atan(bulge)
    const chord = Math.hypot(x1 - x0, y1 - y0)
    const r = chord / (2 * Math.sin(angle / 2))
    // the centre lies off the chord's midpoint, to the left for a positive bulge
    const mx = (x0 + x1) / 2
    const my = (y0 + y1) / 2
    const offset = r * Math.cos(angle / 2)
    const nx = -(y1 - y0) / chord
    const ny = (x1 - x0) / chord
    const cx = mx + nx * offset
    const cy = my + ny * offset
    const start = Math.atan2(y0 - cy, x0 - cx)
    const radius = Math.abs(r)
    // the path is already at (x0, y0), where the arc starts
    this.ellipse(cx, cy, radius, 0, 0, radius, start, angle, 'none')
  }
}

/**
 * Points of a NURBS curve of `degree` through `controls` (x, y pairs), `knots` and optional
 * `weights`, sampled at `samples` + 1 parameters across the curve's domain.
 */
export function sampleSpline(
  degree: number,
  controls: number[],
  knots: number[],
  weights: number[],
  samples: number,
): number[] {
  const n = controls.length / 2
  if (n < 2) return controls.slice()
  const p = Math.max(1, Math.min(degree, n - 1))
  let u = knots
  if (u.length !== n + p + 1) {
    // missing or wrong knots: a clamped uniform vector
    u = []
    for (let i = 0; i < n + p + 1; i++) u.push(i <= p ? 0 : i >= n ? n - p : i - p)
  }
  const lo = u[p]!
  const hi = u[n]!
  const w = (i: number) => (weights.length === n ? weights[i]! : 1)
  const out: number[] = []
  for (let s = 0; s <= samples; s++) {
    const t = Math.min(hi, lo + ((hi - lo) * s) / samples)
    let k = p
    while (k < n - 1 && t >= u[k + 1]!) k++
    // de Boor on homogeneous points
    const dx: number[] = []
    const dy: number[] = []
    const dw: number[] = []
    for (let j = 0; j <= p; j++) {
      const i = k - p + j
      const wi = w(i)
      dx.push(controls[2 * i]! * wi)
      dy.push(controls[2 * i + 1]! * wi)
      dw.push(wi)
    }
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const i = k - p + j
        const span = u[i + p - r + 1]! - u[i]!
        const alpha = span === 0 ? 0 : (t - u[i]!) / span
        dx[j] = (1 - alpha) * dx[j - 1]! + alpha * dx[j]!
        dy[j] = (1 - alpha) * dy[j - 1]! + alpha * dy[j]!
        dw[j] = (1 - alpha) * dw[j - 1]! + alpha * dw[j]!
      }
    }
    const wp = dw[p] || 1
    out.push(dx[p]! / wp, dy[p]! / wp)
  }
  return out
}
