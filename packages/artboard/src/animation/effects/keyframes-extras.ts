// SPDX-License-Identifier: Apache-2.0
// Custom motion extras (docs/spec/motion/custom-motion-extras.md, 11): the pivot a step
// turns about, seeded noise on top of its keyframes and what an additive step keeps. Pure
// functions of the frame, the step's params and its element's box: every renderer plays the
// frame they make.
import type { MotionFrame } from '../frame'
import { valueNoise } from '../random'
import type { EffectContext } from '../registry'

const rad = (deg: number) => (deg * Math.PI) / 180

/** `params.origin` ("x y", % of the box) as numbers, or null: absent, malformed or the centre */
export function pivotOf(origin: unknown): [number, number] | null {
  if (typeof origin !== 'string') return null
  const n = origin.trim().split(/\s+/).map(Number)
  if (n.length !== 2 || !n.every((v) => Number.isFinite(v) && Math.abs(v) <= 1000)) return null
  return n[0] === 50 && n[1] === 50 ? null : (n as [number, number])
}

type M = [number, number, number, number]
const mul = ([a, b, c, d]: M, [e, f, g, h]: M): M => [
  a * e + b * g,
  a * f + b * h,
  c * e + d * g,
  c * f + d * h,
]
const rot = (deg: number): M => {
  const c = Math.cos(rad(deg))
  const s = Math.sin(rad(deg))
  return [c, -s, s, c]
}

/**
 * The move that keeps the pivot `origin` (% of the box) where it is under the frame's turn,
 * scale and shear, added to its x and y (11.2): R(ρ)·d − M·d for the pivot `d` from the
 * box's centre in the element's own axes, M as the player composes the frame (a 3-D turn
 * flattened, as the video export draws it).
 */
export function pivoted(
  f: MotionFrame,
  [ox, oy]: [number, number],
  box: EffectContext['box'],
): MotionFrame {
  const d = [((ox - 50) / 100) * box.width, ((oy - 50) / 100) * box.height]
  const own = rot(box.rotation || 0)
  const k = f.scale ?? 1
  const [kx, ky] = f.skew ?? [0, 0]
  let m = mul(rot(f.rotate ?? 0), [k * (f.sx ?? 1), 0, 0, k * (f.sy ?? 1)])
  m = mul(m, own)
  m = mul(m, [Math.cos(rad(f.ry ?? 0)), 0, 0, Math.cos(rad(f.rx ?? 0))])
  m = mul(m, [1, Math.tan(rad(kx)), Math.tan(rad(ky)), 1])
  const at = (t: M) => [t[0] * d[0]! + t[1] * d[1]!, t[2] * d[0]! + t[3] * d[1]!]
  const rest = at(own)
  const now = at(m)
  const r = (n: number) => Math.round(n * 1000) / 1000
  return { ...f, x: r((f.x ?? 0) + rest[0]! - now[0]!), y: r((f.y ?? 0) + rest[1]! - now[1]!) }
}

/** two octaves of seeded value noise in −1…1 at `t` cycles */
const wobble = (seed: number, t: number) =>
  (valueNoise(seed, t) - 0.5) * 2 * 0.75 +
  (valueNoise(seed ^ 0x9e3779b9, t * 2.1 + 7.3) - 0.5) * 2 * 0.25

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback

/**
 * The step's noise at progress `p` (11.3): x, y in px and a turn in degrees, from
 * `params.noise`, `noiseTurn`, `noiseHz` and `seed` (else the element's), easing in over
 * the first and out over the last min(10 %, 400 ms) of the run; null when it has none.
 */
export function noiseAt(
  p: number,
  { params, seed, duration }: Pick<EffectContext, 'params' | 'seed' | 'duration'>,
): { x: number; y: number; rotate: number } | null {
  const amp = num(params.noise, 0, 1000, 0)
  const turn = num(params.noiseTurn, 0, 180, 0)
  if (!amp && !turn) return null
  const hz = num(params.noiseHz, 0.05, 10, 0.7)
  const s =
    typeof params.seed === 'number' && Number.isFinite(params.seed) ? params.seed >>> 0 : seed
  const t = ((Math.min(1, Math.max(0, p)) * duration) / 1000) * hz
  const ramp = duration > 0 ? Math.min(0.1, 400 / duration) : 0.1
  const e = Math.min(1, p / ramp, (1 - p) / ramp)
  const env = e <= 0 ? 0 : e * e * (3 - 2 * e)
  return {
    x: amp * env * wobble(s, t),
    y: amp * env * wobble((s + 0x51ed27) >>> 0, t),
    rotate: turn * env * wobble((s + 0x2545f491) >>> 0, t),
  }
}

/** what an additive step adds (11.3): its move, turn and scale */
const ADDITIVE = ['x', 'y', 'rotate', 'scale'] as const

/** the frame an additive step plays: the fields it can add, no others */
export function additive(f: MotionFrame): MotionFrame {
  const out: MotionFrame = {}
  for (const k of ADDITIVE) if (f[k] !== undefined) out[k] = f[k]
  return out
}
