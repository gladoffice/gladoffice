// SPDX-License-Identifier: Apache-2.0
/**
 * The paths drawn lines follow (docs/spec/editors.md, Drawn and compound lines): seeded
 * noise, a path flattened into polylines, resampled and smoothed centre lines with their
 * normals, and ribbons round them. Shared by the plain kinds (drawn.ts) and the
 * realistic ones (drawnReal.ts).
 */
import { absoluteCommands } from './pathCommands'

export type End = 'round' | 'flat'

// ───────────────────────────────────────────── noise

/** FNV-1a of the element id */
export function hashId(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: a small fixed PRNG, [0, 1) */
export function prng(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** a random value in [-1, 1] for lattice point `i` of channel `seed` */
export function lattice(seed: number, i: number): number {
  let t = Math.imul(seed ^ Math.imul(i | 0, 0x9e3779b1), 0x85ebca6b)
  t ^= t >>> 13
  t = Math.imul(t, 0xc2b2ae35)
  t ^= t >>> 16
  return ((t >>> 0) / 4294967296) * 2 - 1
}

/** smooth value noise in [-1, 1]; with a period it wraps (closed outlines have no seam) */
export function noise(seed: number, x: number, period = 0): number {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  let a = i
  let b = i + 1
  if (period > 0) {
    a = ((a % period) + period) % period
    b = ((b % period) + period) % period
  }
  return lattice(seed, a) * (1 - u) + lattice(seed, b) * u
}

/** two octaves */
export function fbm(seed: number, x: number, period = 0): number {
  return (noise(seed, x, period) + 0.5 * noise(seed + 101, x * 2, period * 2)) / 1.5
}

/** noise along a run: `s` px with features about `wave` px apart, wrapping on a loop */
export function along(seed: number, s: number, wave: number, run: Run, octaves = 2): number {
  if (run.closed) {
    const period = Math.max(1, Math.round(run.len / wave))
    const x = (s / run.len) * period
    return octaves > 1 ? fbm(seed, x, period) : noise(seed, x, period)
  }
  return octaves > 1 ? fbm(seed, s / wave) : noise(seed, s / wave)
}

// ───────────────────────────────────────────── paths

export interface Poly {
  x: number[]
  y: number[]
  closed: boolean
}

/** the path as polylines (curves cut into short chords) */
export function flatten(d: string): Poly[] {
  const out: Poly[] = []
  let cur: Poly | null = null
  let x = 0
  let y = 0
  let sx = 0
  let sy = 0
  const add = (px: number, py: number) => {
    if (!cur) cur = { x: [x], y: [y], closed: false }
    const n = cur.x.length
    if (Math.abs(cur.x[n - 1]! - px) > 1e-6 || Math.abs(cur.y[n - 1]! - py) > 1e-6) {
      cur.x.push(px)
      cur.y.push(py)
    }
    x = px
    y = py
  }
  const end = () => {
    if (cur && cur.x.length > 1) out.push(cur)
    cur = null
  }
  for (const c of absoluteCommands(d)) {
    const p = c.pts
    if (c.op === 'M') {
      end()
      x = sx = p[0]!
      y = sy = p[1]!
      cur = { x: [x], y: [y], closed: false }
    } else if (c.op === 'L') add(p[0]!, p[1]!)
    else if (c.op === 'C' || c.op === 'Q') {
      const ctrl =
        c.op === 'C'
          ? [x, y, p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!]
          : [x, y, p[0]!, p[1]!, p[2]!, p[3]!]
      let len = 0
      for (let i = 2; i < ctrl.length; i += 2)
        len += Math.hypot(ctrl[i]! - ctrl[i - 2]!, ctrl[i + 1]! - ctrl[i - 1]!)
      const n = Math.min(64, Math.max(2, Math.ceil(len / 4)))
      for (let k = 1; k <= n; k++) {
        const t = k / n
        const u = 1 - t
        if (c.op === 'C') {
          const [a, b, cc, dd] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
          add(
            a * ctrl[0]! + b * ctrl[2]! + cc * ctrl[4]! + dd * ctrl[6]!,
            a * ctrl[1]! + b * ctrl[3]! + cc * ctrl[5]! + dd * ctrl[7]!,
          )
        } else {
          const [a, b, cc] = [u * u, 2 * u * t, t * t]
          add(
            a * ctrl[0]! + b * ctrl[2]! + cc * ctrl[4]!,
            a * ctrl[1]! + b * ctrl[3]! + cc * ctrl[5]!,
          )
        }
      }
    } else if (c.op === 'Z') {
      const poly = cur as Poly | null
      if (poly) {
        const n = poly.x.length
        // the closing segment is implied
        if (n > 1 && Math.hypot(poly.x[n - 1]! - sx, poly.y[n - 1]! - sy) < 1e-6) {
          poly.x.pop()
          poly.y.pop()
        }
        poly.closed = poly.x.length > 2
      }
      end()
      x = sx
      y = sy
    }
  }
  end()
  return out
}

/** a centre line, sampled about evenly: points, left normals, distance along */
export interface Run {
  x: number[]
  y: number[]
  nx: number[]
  ny: number[]
  s: number[]
  len: number
  closed: boolean
}

export function resample(poly: Poly, step: number): { x: number[]; y: number[] } {
  const px = poly.closed ? [...poly.x, poly.x[0]!] : poly.x
  const py = poly.closed ? [...poly.y, poly.y[0]!] : poly.y
  const cum = [0]
  for (let i = 1; i < px.length; i++)
    cum.push(cum[i - 1]! + Math.hypot(px[i]! - px[i - 1]!, py[i]! - py[i - 1]!))
  const len = cum[cum.length - 1]!
  const n = poly.closed
    ? Math.max(8, Math.round(len / step))
    : Math.max(2, Math.ceil(len / step) + 1)
  const x: number[] = []
  const y: number[] = []
  let j = 0
  for (let i = 0; i < n; i++) {
    const at = poly.closed ? (i / n) * len : (i / (n - 1)) * len
    while (j < cum.length - 2 && cum[j + 1]! < at) j++
    const seg = cum[j + 1]! - cum[j]!
    const t = seg > 0 ? (at - cum[j]!) / seg : 0
    x.push(px[j]! + (px[j + 1]! - px[j]!) * t)
    y.push(py[j]! + (py[j + 1]! - py[j]!) * t)
  }
  return { x, y }
}

/** a moving average over `k` samples each side (ends stay put): rounds the corners */
export function smooth(x: number[], y: number[], closed: boolean, k: number): void {
  const n = x.length
  if (k < 1 || n < 3) return
  for (let pass = 0; pass < 2; pass++) {
    const ox = x.slice()
    const oy = y.slice()
    for (let i = 0; i < n; i++) {
      const r = closed ? Math.min(k, Math.floor((n - 1) / 2)) : Math.min(k, i, n - 1 - i)
      if (r < 1) continue
      let sx = 0
      let sy = 0
      for (let o = -r; o <= r; o++) {
        const j = closed ? (i + o + n) % n : i + o
        sx += ox[j]!
        sy += oy[j]!
      }
      x[i] = sx / (2 * r + 1)
      y[i] = sy / (2 * r + 1)
    }
  }
}

export function makeRun(x: number[], y: number[], closed: boolean): Run {
  const n = x.length
  const nx: number[] = []
  const ny: number[] = []
  const s: number[] = [0]
  for (let i = 0; i < n; i++) {
    const a = closed ? (i - 1 + n) % n : Math.max(0, i - 1)
    const b = closed ? (i + 1) % n : Math.min(n - 1, i + 1)
    const tx = x[b]! - x[a]!
    const ty = y[b]! - y[a]!
    const l = Math.hypot(tx, ty) || 1
    nx.push(-ty / l)
    ny.push(tx / l)
    if (i > 0) s.push(s[i - 1]! + Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!))
  }
  const len = s[n - 1]! + (closed ? Math.hypot(x[0]! - x[n - 1]!, y[0]! - y[n - 1]!) : 0)
  return { x, y, nx, ny, s, len, closed }
}

/** the run's point and normal at distance `at` (wraps on a loop, clamps on a line) */
export function pointAt(run: Run, at: number): [number, number, number, number] {
  const n = run.x.length
  if (run.closed) at = ((at % run.len) + run.len) % run.len
  else at = Math.min(run.len, Math.max(0, at))
  // binary search for the sample before `at`
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (run.s[mid]! <= at) lo = mid
    else hi = mid - 1
  }
  const i = lo
  const j = run.closed ? (i + 1) % n : Math.min(n - 1, i + 1)
  const seg = (j === 0 ? run.len : run.s[j]!) - run.s[i]!
  const t = seg > 0 && j !== i ? (at - run.s[i]!) / seg : 0
  const mx = run.nx[i]! + (run.nx[j]! - run.nx[i]!) * t
  const my = run.ny[i]! + (run.ny[j]! - run.ny[i]!) * t
  const ml = Math.hypot(mx, my) || 1
  return [
    run.x[i]! + (run.x[j]! - run.x[i]!) * t,
    run.y[i]! + (run.y[j]! - run.y[i]!) * t,
    mx / ml,
    my / ml,
  ]
}

/** the stretch of a run from `a` to `b` (on a loop, `b` may pass the end) */
export function slice(run: Run, a: number, b: number): Run {
  const x: number[] = []
  const y: number[] = []
  const push = (at: number) => {
    const [px, py] = pointAt(run, at)
    x.push(px)
    y.push(py)
  }
  push(a)
  const n = run.x.length
  // the samples strictly between a and b, from the first after a (going round a loop)
  let lap = run.closed ? Math.floor(a / run.len) * run.len : 0
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (run.s[mid]! + lap <= a + 1e-6) lo = mid + 1
    else hi = mid
  }
  for (let k = 0, i = lo; k < n; k++, i++) {
    if (i >= n) {
      if (!run.closed) break
      i = 0
      lap += run.len
    }
    const at = run.s[i]! + lap
    if (at >= b - 1e-6) break
    x.push(run.x[i]!)
    y.push(run.y[i]!)
  }
  push(b)
  return makeRun(x, y, false)
}

/** a run's two edges as rings: one for a line (with its ends), two for a loop */
export function ribbon(run: Run, hl: number[], hr: number[], start: End, end: End): number[][] {
  const n = run.x.length
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i < n; i++) {
    left.push(run.x[i]! + run.nx[i]! * hl[i]!, run.y[i]! + run.ny[i]! * hl[i]!)
    right.push(run.x[i]! - run.nx[i]! * hr[i]!, run.y[i]! - run.ny[i]! * hr[i]!)
  }
  const reversed = (pts: number[]) => {
    const out: number[] = []
    for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i]!, pts[i + 1]!)
    return out
  }
  if (run.closed) return [left, reversed(right)]
  const cap = (i: number, from: number, to: number): number[] => {
    // round: half a circle from one edge to the other, round the end
    const r = (hl[i]! + hr[i]!) / 2
    const c = (hl[i]! - hr[i]!) / 2
    const [nx, ny] = [run.nx[i]!, run.ny[i]!]
    const [tx, ty] = [ny, -nx]
    const m = Math.max(3, Math.min(12, Math.ceil(r * 1.5)))
    const out: number[] = []
    for (let k = 1; k < m; k++) {
      const a = from + ((to - from) * k) / m
      out.push(
        run.x[i]! + nx * (c + Math.cos(a) * r) + tx * Math.sin(a) * r,
        run.y[i]! + ny * (c + Math.cos(a) * r) + ty * Math.sin(a) * r,
      )
    }
    return out
  }
  const ring = [...left]
  if (end === 'round') ring.push(...cap(n - 1, 0, Math.PI))
  ring.push(...reversed(right))
  if (start === 'round') ring.push(...cap(0, Math.PI, 2 * Math.PI))
  return [ring]
}

export function signedArea(ring: number[]): number {
  let a = 0
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    a += ring[i]! * ring[j + 1]! - ring[j]! * ring[i + 1]!
  }
  return a / 2
}

/** the ring turned to run with `sign` (its area's sign) */
export function orient(ring: number[], sign: number): number[] {
  if (Math.sign(signedArea(ring)) === sign || sign === 0) return ring
  const out: number[] = []
  for (let i = ring.length - 2; i >= 0; i -= 2) out.push(ring[i]!, ring[i + 1]!)
  return out
}
