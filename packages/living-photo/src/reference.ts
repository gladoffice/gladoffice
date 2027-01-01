// SPDX-License-Identifier: Apache-2.0
// The CPU reference of the runtime's motion (docs/spec/living-photo.md, 3.1): the phase,
// the harmonics, the mask weights and the water and cloud displacement, in the same
// formulas as the GLSL in runtime.ts. Unit tests check the reference; a test checks that
// LIVING_K below equals the `K` the runtime states inside its own body.
import type { LivingPlan } from './types'

const TAU = Math.PI * 2

/** every constant the shader's motion uses (the runtime states the same object as `K`) */
export const LIVING_K = {
  /** waves: p = a·Z + b·X − 2πkφ + c; dy = Σ ay·sin p; dx = Σ ax·cos(p + ex); Z = 1/(d + z0) */
  wave: {
    w: [1.25, 1.7, 2.4, 3.1],
    a: [2.1, 3.3, 5.7, 9.1],
    b: [0.9, -1.4, 2.2, -3.1],
    c: [0, 1.3, 4, 2.2],
    ay: [0.0055, 0.0035, 0.0018, 0.0009],
    ax: [0.003, 0.0022, 0, 0.0012],
    ex: [0.4, 0, 0, 0],
    z0: 0.035,
  },
  /** ripples: p = (a·y + b·x)/scale − 2πkφ + c, weaker with distance (near + (1 − near)·d) */
  ripple: {
    w: [1.9, 2.6, 3.4, 4.3],
    a: [61, 47, 89, 133],
    b: [23, -31, 11, -57],
    c: [0, 1.7, 4.1, 2.9],
    ay: [0.0016, 0.0011, 0.0006, 0.0003],
    ax: [0.0009, 0.001, 0.0006, 0.0002],
    near: 0.35,
  },
  /** clouds: dx = Σ₀₁ m·sin(a·y + b·x − 2πkφ + c), dy = Σ₂₃ likewise; amount 1 = the prototype */
  cloud: {
    w: [0.35, 0.55, 0.3, 0.5],
    a: [5, 11, 6, 2],
    b: [2.3, -3.1, 4, 9],
    c: [0, 1, 2, 0],
    m: [0.0045, 0.0025, 0.003, 0.0015],
    /** the flow map's drift per cycle at drift 1, of the photo's width */
    drift: 0.03,
  },
  /** flow: the copies' offset per cycle at amount 0.6 and scale 1; ripples on top at `rip` */
  flow: { v: 0.02, w: 0.6, rip: 0.35 },
  /** the water amount that draws the prototype's waves */
  water: 0.6,
  /** freeze, water, sky: smoothstep edges of a mask channel */
  edge: [0.1, 0.9],
  /** the default water's feather below the horizon, the sky's floor in a sky mask, the depth floor in a water mask */
  horizon: [0.001, 0.02],
  skyFloor: 0.35,
  depthFloor: 0.04,
  /** push: the zoom at amount 1 and e = 1 (e = ½ − ½·cos 2πφ), the pull toward the sun */
  push: [0.15, 0.25],
  /** depth: the sway at amount 1 and nearness 1 (of the shown width), the nearness at the horizon,
   *  the fall-off outside a nearer thing (of the long side) */
  depth: { shift: 0.03, far: 0.15, fall: 0.06 },
} as const

/** the loop's phase 0–1 `t` ms in: whole milliseconds wrap exactly at the period */
export function phase(st: number, t: number, d: number): number {
  return ((((st + t) % d) + d) % d) / d
}

/** a base angular speed (rad/s) at `speed` as a whole harmonic k ≥ 1 of the period `d` ms */
export function harmonic(w: number, speed: number, d: number): number {
  return Math.max(1, Math.round((w * speed * d) / 1000 / TAU))
}

const ease = (x: number) => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}
const sm = (a: number, b: number, x: number) => ease((x - a) / (b - a))
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

/** what the displacement needs: the plan and the masks (0–1 per channel) where present */
export interface Field {
  plan: LivingPlan
  /** the photo's width / height */
  asp: number
  /** the masks at a point (uncropped photo coordinates); absent: no masks */
  mask?: (x: number, y: number) => [number, number, number]
  /** which mask channels have any pixels: water, sky, freeze */
  has?: [boolean, boolean, boolean]
}

/** water, sky and freeze weights 0–1 at (x, y) (uncropped photo coordinates) */
function weights(f: Field, x: number, y: number): [number, number, number] {
  const hz = f.plan.hz
  const m = f.mask ? f.mask(x, y) : [0, 0, 0]
  const has = f.has ?? [false, false, false]
  const [e0, e1] = LIVING_K.edge
  const alt = Math.max(0, (hz - y) / Math.max(hz, 1e-3)) ** 0.8
  const water = has[0]
    ? sm(e0, e1, m[0])
    : sm(hz + LIVING_K.horizon[0], hz + LIVING_K.horizon[1], y)
  const sky = has[1] ? sm(e0, e1, m[1]) * (LIVING_K.skyFloor + (1 - LIVING_K.skyFloor) * alt) : alt
  const freeze = has[2] ? sm(e0, e1, m[2]) : 0
  return [water, sky, freeze]
}

/** the water's depth factor: 0 at the horizon, 1 at the bottom */
function depth(f: Field, y: number): number {
  const d = clamp01((y - f.plan.hz) / Math.max(1 - f.plan.hz, 1e-3))
  return f.has?.[0] ? Math.max(d, LIVING_K.depthFloor) : d
}

/** the water's displacement at (x, y) before the mask weights; flow: copy A's offset */
export function waterDisplacement(f: Field, x: number, y: number, ph: number): [number, number] {
  const w = f.plan.l.water
  if (!w) return [0, 0]
  const d = depth(f, y)
  const amp = (w.amount / LIVING_K.water) * Math.sqrt(w.scale)
  let dx = 0
  let dy = 0
  const K = w.mode === 'waves' ? LIVING_K.wave : LIVING_K.ripple
  const Z = 1 / (d + LIVING_K.wave.z0)
  const X = (x - 0.5) * Z
  for (let i = 0; i < 4; i++) {
    const k = harmonic(K.w[i]!, w.speed, f.plan.d)
    const p =
      w.mode === 'waves'
        ? (LIVING_K.wave.a[i]! * Z + LIVING_K.wave.b[i]! * X) / w.scale - TAU * k * ph + K.c[i]!
        : (LIVING_K.ripple.a[i]! * y + LIVING_K.ripple.b[i]! * x) / w.scale - TAU * k * ph + K.c[i]!
    dy += K.ay[i]! * Math.sin(p)
    dx += K.ax[i]! * Math.cos(p + (w.mode === 'waves' ? LIVING_K.wave.ex[i]! : 0))
  }
  let g = w.mode === 'waves' ? d : LIVING_K.ripple.near + (1 - LIVING_K.ripple.near) * d
  if (w.mode === 'flow') {
    g *= LIVING_K.flow.rip
    const [vx, vy] = flowVector(f)
    const a = (harmonic(LIVING_K.flow.w, w.speed, f.plan.d) * ph) % 1
    // the shader samples copy A at m − v·(a − ½): the picture runs along v
    return [dx * g * amp - vx * (a - 0.5), dy * g * amp - vy * (a - 0.5)]
  }
  return [dx * g * amp, dy * g * amp]
}

/** the flow's offset per cycle (photo coordinates; y scaled by the aspect) */
function flowVector(f: Field): [number, number] {
  const w = f.plan.l.water
  if (!w || w.mode !== 'flow') return [0, 0]
  const r = ((w.angle ?? 0) * Math.PI) / 180
  const v = (LIVING_K.flow.v * w.amount * w.scale) / LIVING_K.water
  return [Math.cos(r) * v, Math.sin(r) * v * f.asp]
}

/** the clouds' wobble at (x, y) before the mask weights */
function cloudDisplacement(f: Field, x: number, y: number, ph: number): [number, number] {
  const c = f.plan.l.clouds
  if (!c) return [0, 0]
  const K = LIVING_K.cloud
  const s = (i: number) =>
    K.m[i]! *
    Math.sin(K.a[i]! * y + K.b[i]! * x - TAU * harmonic(K.w[i]!, c.speed, f.plan.d) * ph + K.c[i]!)
  return [(s(0) + s(1)) * c.amount, (s(2) + s(3)) * c.amount]
}

/**
 * The offset the shader adds to (x, y) before it samples the photo: water where the water
 * weight is, clouds in the sky elsewhere, nothing in the freeze mask.
 */
export function displacement(f: Field, x: number, y: number, ph: number): [number, number] {
  const [wm, sk, fz] = weights(f, x, y)
  const [wx, wy] = waterDisplacement(f, x, y, ph)
  const [cx, cy] = cloudDisplacement(f, x, y, ph)
  const k = 1 - fz
  return [(wx * wm + cx * sk * (1 - wm)) * k, (wy * wm + cy * sk * (1 - wm)) * k]
}

/** a seeded generator 0–1 */
function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * `n` sparkles drawn from a w × h weight grid by mulberry32(seed): five numbers each, x and
 * y (0–1), the twinkle's phase offset, its base angular speed (rad/s) and its strength.
 */
export function sparklePoints(
  weight: Float32Array,
  w: number,
  h: number,
  n: number,
  seed: number,
): Float32Array {
  const cum = new Float64Array(w * h)
  let tot = 0
  for (let i = 0; i < cum.length; i++) cum[i] = tot += weight[i]!
  const rnd = mulberry32(seed)
  const out = new Float32Array(tot > 0 ? n * 5 : 0)
  for (let j = 0; j < out.length; j += 5) {
    const r = rnd() * tot
    let lo = 0
    let hi = cum.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cum[mid]! < r) lo = mid + 1
      else hi = mid
    }
    out.set(
      [
        ((lo % w) + rnd()) / w,
        (Math.floor(lo / w) + rnd()) / h,
        rnd() * TAU,
        (1.5 + 2.5 * rnd()) * 2.2,
        0.4 + 0.6 * rnd(),
      ],
      j,
    )
  }
  return out
}
