// SPDX-License-Identifier: Apache-2.0
/**
 * A light field's flow (docs/spec/video.md, 14, Flow): a steady seeded curl-noise field (up
 * to 3 octaves) plus a whirl about the layer's centre, held in by a soft rim, that dust
 * specks ride. Each speck's path is worked out once (RK2 through the field, a knot every
 * sixth of a flow second, cached) and read at its flow time with Catmull-Rom; the flow time
 * is the integral of the keyed `wind` since the moving `front` released the speck. So the
 * same moment always gives the same places, with no state carried from frame to frame.
 */
import { mulberry32 } from '../animation/random'
import type { FieldKey } from '../types-lightfield'
import { keyValue, type ResolvedLayer } from './params'

const TAU = Math.PI * 2
/** knots a flow second, and RK2 steps between two knots */
const KNOTS = 6
const SUB = 4
/** the most path floats one layer keeps (about 32 MB): beyond, specks hold their last place */
const MAX_FLOATS = 8_000_000
/** the whirl's ellipse: this many times as wide as tall */
const WIDE = 1.6
/** the soft rim, in radii: beyond it the specks are drawn back in */
const RIM = 1.35
/** the half size of the velocity grid, units; outside it the field is worked out directly */
const GRID_X = 3200
const GRID_Y = 2000

/** a seeded 2D gradient noise writing its derivative (d/dx, d/dy) into `out` */
function gradientNoise(seed: number) {
  const rnd = mulberry32(seed)
  const perm = new Uint8Array(512)
  const p = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[p[i], p[j]] = [p[j]!, p[i]!]
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]!
  const gx = new Float32Array(256)
  const gy = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const a = rnd() * TAU
    gx[i] = Math.cos(a)
    gy[i] = Math.sin(a)
  }
  return (x: number, y: number, out: Float64Array) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const X = xi & 255
    const Y = yi & 255
    const h00 = perm[perm[X]! + Y]!
    const h10 = perm[perm[X + 1]! + Y]!
    const h01 = perm[perm[X]! + Y + 1]!
    const h11 = perm[perm[X + 1]! + Y + 1]!
    const n00 = gx[h00]! * fx + gy[h00]! * fy
    const n10 = gx[h10]! * (fx - 1) + gy[h10]! * fy
    const n01 = gx[h01]! * fx + gy[h01]! * (fy - 1)
    const n11 = gx[h11]! * (fx - 1) + gy[h11]! * (fy - 1)
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const du = 30 * fx * fx * (fx * (fx - 2) + 1)
    const dv = 30 * fy * fy * (fy * (fy - 2) + 1)
    const k = n00 - n10 - n01 + n11
    out[0] =
      gx[h00]! +
      u * (gx[h10]! - gx[h00]!) +
      v * (gx[h01]! - gx[h00]!) +
      u * v * (gx[h00]! - gx[h10]! - gx[h01]! + gx[h11]!) +
      du * (n10 - n00 + v * k)
    out[1] =
      gy[h00]! +
      u * (gy[h10]! - gy[h00]!) +
      v * (gy[h01]! - gy[h00]!) +
      u * v * (gy[h00]! - gy[h10]! - gy[h01]! + gy[h11]!) +
      dv * (n01 - n00 + u * k)
  }
}

/** the flow's numbers that shape the paths */
type FlowShape = Pick<ResolvedLayer, 'curl' | 'curlScale' | 'octaves' | 'swirl' | 'radius'>

/** the steady velocity at a point of the layer's plane, units a second, into `out` */
export function velocityField(shape: FlowShape, seed: number) {
  const noise = gradientNoise(seed)
  const d = new Float64Array(2)
  const oct = Math.max(1, Math.min(3, shape.octaves))
  const L = shape.curlScale
  const curlAt = (x: number, y: number, out: Float64Array) => {
    let vx = 0
    let vy = 0
    let amp = 1
    let l = L
    for (let o = 0; o < oct; o++) {
      noise(x / l + o * 17.3, y / l - o * 9.1, d)
      // the curl of the stream function amp · l · noise(p / l)
      vx += amp * d[1]!
      vy -= amp * d[0]!
      amp *= 0.5
      l *= 0.5
    }
    out[0] = vx
    out[1] = vy
  }
  // the curl's rms over a seeded spread of points, so `curl` is its speed in units a second
  let rms = 0
  if (shape.curl > 0) {
    const rnd = mulberry32(seed ^ 0x5bd1e995)
    for (let i = 0; i < 256; i++) {
      curlAt((rnd() - 0.5) * 8 * L, (rnd() - 0.5) * 8 * L, d)
      rms += d[0]! * d[0]! + d[1]! * d[1]!
    }
    rms = Math.sqrt(rms / 256) || 1
  }
  const kc = shape.curl > 0 ? shape.curl / rms : 0
  const R = shape.radius
  const fast = Math.abs(shape.swirl) + shape.curl
  return (x: number, y: number, out: Float64Array) => {
    let vx = 0
    let vy = 0
    if (kc) {
      curlAt(x, y, out)
      vx = out[0]! * kc
      vy = out[1]! * kc
    }
    if (R > 0) {
      const r = Math.hypot(x / WIDE, y)
      if (shape.swirl && r > 1e-6) {
        // along the ellipse through the point, counterclockwise for a positive swirl
        const tx = -y * WIDE * WIDE
        const ty = x
        const tl = Math.hypot(tx, ty)
        const prof = (shape.swirl * (r / R) * Math.exp(1 - r / R)) / tl
        vx += tx * prof
        vy += ty * prof
      }
      // the soft rim: beyond 1.35 times the radius, drawn back in
      if (r > RIM * R) {
        const pl = Math.hypot(x, y)
        const k = (fast * Math.min(1, (r - RIM * R) / R)) / pl
        vx -= x * k
        vy -= y * k
      }
    }
    out[0] = vx
    out[1] = vy
  }
}

/** a layer's precomputed paths: knot-major, each knot x, y a speck */
export interface FlowPaths {
  knots: Float32Array[]
  /** the most knots kept */
  max: number
  n: number
  extend(count: number): void
}

const pathsCache = new Map<string, FlowPaths>()

/**
 * The paths of `n` specks from `rest` (x, y, z a speck, the layer's own space) through the
 * layer's flow, each at its own speed (0.72–1.28 by `h`); cached by `key` (the caller's
 * name for the rest places) and the flow's shape.
 */
export function flowPaths(
  shape: FlowShape,
  seed: number,
  key: string,
  rest: Float32Array,
  h: Float32Array,
  n: number,
): FlowPaths {
  const ck = `${key}|${seed}|${shape.curl}|${shape.curlScale}|${shape.octaves}|${shape.swirl}|${shape.radius}`
  const hit = pathsCache.get(ck)
  if (hit) return hit
  if (pathsCache.size > 6) pathsCache.clear()
  const field = velocityField(shape, seed)
  // the velocity on a grid (bilinear between), the curl's smallest whirl a few cells wide
  let cell = Math.max(4, shape.curlScale / (8 << Math.max(0, Math.min(2, shape.octaves - 1))))
  cell = Math.max(cell, Math.sqrt((4 * GRID_X * GRID_Y) / 400_000))
  const gw = Math.ceil((2 * GRID_X) / cell) + 1
  const gh = Math.ceil((2 * GRID_Y) / cell) + 1
  const grid = new Float32Array(gw * gh * 2)
  const v = new Float64Array(2)
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      field(-GRID_X + i * cell, -GRID_Y + j * cell, v)
      grid[(j * gw + i) * 2] = v[0]!
      grid[(j * gw + i) * 2 + 1] = v[1]!
    }
  const vel = (x: number, y: number, out: Float64Array) => {
    const gx = (x + GRID_X) / cell
    const gy = (y + GRID_Y) / cell
    if (gx < 0 || gy < 0 || gx >= gw - 1 || gy >= gh - 1) return field(x, y, out)
    const i = gx | 0
    const j = gy | 0
    const u = gx - i
    const w = gy - j
    const o = (j * gw + i) * 2
    const o2 = o + gw * 2
    out[0] =
      (grid[o]! * (1 - u) + grid[o + 2]! * u) * (1 - w) +
      (grid[o2]! * (1 - u) + grid[o2 + 2]! * u) * w
    out[1] =
      (grid[o + 1]! * (1 - u) + grid[o + 3]! * u) * (1 - w) +
      (grid[o2 + 1]! * (1 - u) + grid[o2 + 3]! * u) * w
  }
  const first = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    first[i * 2] = rest[i * 3]!
    first[i * 2 + 1] = rest[i * 3 + 1]!
  }
  const dt = 1 / (KNOTS * SUB)
  const paths: FlowPaths = {
    knots: [first],
    max: Math.max(2, Math.floor(MAX_FLOATS / (2 * Math.max(1, n)))),
    n,
    extend(count) {
      const want = Math.min(this.max, count)
      while (this.knots.length < want) {
        const prev = this.knots[this.knots.length - 1]!
        const next = new Float32Array(n * 2)
        for (let i = 0; i < n; i++) {
          const k = 0.72 + 0.56 * h[i]!
          let x = prev[i * 2]!
          let y = prev[i * 2 + 1]!
          for (let s = 0; s < SUB; s++) {
            vel(x, y, v)
            const mx = x + v[0]! * k * dt * 0.5
            const my = y + v[1]! * k * dt * 0.5
            vel(mx, my, v)
            x += v[0]! * k * dt
            y += v[1]! * k * dt
          }
          next[i * 2] = x
          next[i * 2 + 1] = y
        }
        this.knots.push(next)
      }
    },
  }
  pathsCache.set(ck, paths)
  return paths
}

/** speck `i`'s place `s` flow seconds along its path (Catmull-Rom), x, y into `out` at `o` */
export function pathAt(paths: FlowPaths, i: number, s: number, out: Float32Array, o: number) {
  const q = Math.max(0, s) * KNOTS
  const last = paths.knots.length - 1
  if (q >= last) {
    const k = paths.knots[last]!
    out[o] = k[i * 2]!
    out[o + 1] = k[i * 2 + 1]!
    return
  }
  const k1 = Math.floor(q)
  const u = q - k1
  const p0 = paths.knots[Math.max(0, k1 - 1)]!
  const p1 = paths.knots[k1]!
  const p2 = paths.knots[k1 + 1]!
  const p3 = paths.knots[Math.min(last, k1 + 2)]!
  const u2 = u * u
  const u3 = u2 * u
  for (let c = 0; c < 2; c++) {
    const a = p0[i * 2 + c]!
    const b = p1[i * 2 + c]!
    const cc = p2[i * 2 + c]!
    const d = p3[i * 2 + c]!
    out[o + c] =
      0.5 *
      (2 * b + (cc - a) * u + (2 * a - 5 * b + 4 * cc - d) * u2 + (3 * b - a - 3 * cc + d) * u3)
  }
}

/** the knots `paths` needs for `s` flow seconds */
export const knotsFor = (s: number) => Math.ceil(Math.max(0, s) * KNOTS) + 3

/** steps a second of the wind and front tables */
const STEPS = 120

/**
 * A layer's flow clock at `seconds`: the flow time so far (`time`, the integral of `wind`),
 * the front now, and for a speck at x the flow time when the front reached it (`at`, -1
 * when it has not yet). With no keys: wind × seconds, and released at 0 left of the front.
 */
export function flowClock(
  windKeys: readonly FieldKey[] | undefined,
  wind: number,
  frontKeys: readonly FieldKey[] | undefined,
  front: number,
  seconds: number,
) {
  const t = Math.max(0, seconds)
  const m = Math.ceil(t * STEPS)
  let S: Float64Array | null = null
  let time = wind * t
  if (windKeys?.length) {
    // the integral of the eased wind, trapezoids of 1/120 s
    S = new Float64Array(m + 1)
    let prev = keyValue(windKeys, 0)
    for (let j = 1; j <= m; j++) {
      const tj = Math.min(t, j / STEPS)
      const cur = keyValue(windKeys, tj * 1000)
      S[j] = S[j - 1]! + ((prev + cur) / 2) * (tj - Math.min(t, (j - 1) / STEPS))
      prev = cur
    }
    time = S[m]!
  }
  const sAt = (tt: number) => {
    if (!S) return wind * tt
    const q = Math.min(m, tt * STEPS)
    const j = Math.floor(q)
    return j >= m ? S[m]! : S[j]! + (S[j + 1]! - S[j]!) * (q - j)
  }
  let F: Float64Array | null = null
  if (frontKeys?.length) {
    // where the front has been, as far as it has gone (a front that steps back releases none again)
    F = new Float64Array(m + 1)
    let most = -Infinity
    for (let j = 0; j <= m; j++) {
      most = Math.max(most, keyValue(frontKeys, Math.min(t, j / STEPS) * 1000))
      F[j] = most
    }
  }
  const frontNow = F ? F[m]! : front
  return {
    time,
    front: frontNow,
    /** the flow time when the front reached `x`, or -1 */
    at(x: number): number {
      if (!F) return x < front ? 0 : -1
      if (!(x < F[m]!)) return -1
      if (x < F[0]!) return 0
      let lo = 0
      let hi = m
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (F[mid]! > x) hi = mid
        else lo = mid
      }
      const span = F[hi]! - F[lo]!
      const q = lo + (span > 0 ? (x - F[lo]!) / span : 1)
      return sAt(Math.min(t, q / STEPS))
    },
  }
}
