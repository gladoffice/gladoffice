// SPDX-License-Identifier: Apache-2.0
/**
 * The space camera's path (docs/spec/fly-through.md, 9.3): the stops' eyes and targets as
 * Hermite curves with Catmull-Rom tangents over the path's length, so the camera is smooth
 * through every stop and rests at each. Pure and Node-safe.
 */
import type { Vec3 } from '../../types-fly-through-space'
import type { ResolvedStop } from './resolve'
import { REST_DISTANCE } from '../road/camera'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** the path's length at each stop: the summed distance between eyes (0 at the first) */
export function pathLengths(stops: readonly ResolvedStop[]): number[] {
  let at = 0
  return stops.map((s, i) => (i === 0 ? 0 : (at += dist(stops[i - 1]!.view.eye, s.view.eye))))
}

export interface SpaceCamera {
  eye: Vec3
  target: Vec3
  up: Vec3
  fov: number
  roll: number
}

/** the Hermite point at u of the segment i → i + 1 of `points` placed at path lengths `at` */
function hermite(points: Vec3[], at: number[], i: number, u: number): Vec3 {
  const n = points.length - 1
  const tangent = (k: number, axis: number) => {
    const a = Math.max(0, k - 1)
    const b = Math.min(n, k + 1)
    const ds = at[b]! - at[a]!
    return ds > 0 ? (points[b]![axis]! - points[a]![axis]!) / ds : 0
  }
  const h = at[i + 1]! - at[i]!
  const u2 = u * u
  const u3 = u2 * u
  return [0, 1, 2].map(
    (axis) =>
      (2 * u3 - 3 * u2 + 1) * points[i]![axis]! +
      (u3 - 2 * u2 + u) * tangent(i, axis) * h +
      (-2 * u3 + 3 * u2) * points[i + 1]![axis]! +
      (u3 - u2) * tangent(i + 1, axis) * h,
  ) as Vec3
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const same = (a: Vec3, b: Vec3) => dist(a, b) < 1e-6
/** the shortest turn from angle a to b, degrees, at u */
const turnTo = (a: number, b: number, u: number) => a + (((((b - a) % 360) + 540) % 360) - 180) * u

/**
 * Between two city stops over the same globe: the eye along the great circle at the stops'
 * heights, raised in the middle by 0.4 × the angle × the radius (at most 1.5 radii), looking
 * down at the surface, so the camera never goes through the planet (9.3); null otherwise
 */
function globeFlight(a: ResolvedStop, b: ResolvedStop, u: number): SpaceCamera | null {
  const oa = a.orbit
  const ob = b.orbit
  if (!oa || !ob || !same(oa.center, ob.center) || oa.radius !== ob.radius) return null
  const c = oa.center
  const da = unit(a.view.eye.map((v, k) => v - c[k]!) as Vec3)
  const db = unit(b.view.eye.map((v, k) => v - c[k]!) as Vec3)
  const cos = Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1] + da[2] * db[2]))
  const angle = Math.acos(cos)
  let dir: Vec3
  if (angle < 1e-6) dir = da
  else {
    const s = Math.sin(angle)
    const wa = Math.sin((1 - u) * angle) / s
    const wb = Math.sin(u * angle) / s
    dir = unit([0, 1, 2].map((k) => da[k]! * wa + db[k]! * wb) as Vec3)
  }
  const lift = Math.min(0.4 * angle * oa.radius, 1.5 * oa.radius) * Math.sin(Math.PI * u)
  const alt = oa.alt + (ob.alt - oa.alt) * u + lift
  const at = (r: number) => [0, 1, 2].map((k) => c[k]! + dir[k]! * r) as Vec3
  const up = [0, 1, 2].map((k) => a.up[k]! + (b.up[k]! - a.up[k]!) * u) as Vec3
  return {
    eye: at(oa.radius + alt),
    target: at(oa.radius),
    up,
    fov: a.view.fov + (b.view.fov - a.view.fov) * u,
    roll: turnTo(a.view.roll, b.view.roll, u),
  }
}

/** a long jump's rise: the eye backs away by this share of the distance, at most JUMP_RISE_MAX */
export const JUMP_RISE = 0.35
export const JUMP_RISE_MAX = 8 * REST_DISTANCE

/**
 * The camera at progress u of a direct jump from stop a to stop b (docs/spec/fly-through.md,
 * 11.1): the eye and the target straight between the two views, the eye backing away from what
 * it looks at (and up by half as much) by `min(0.35 · d, 8 · D) · sin(π u)`; two city stops over
 * the same globe fly its great circle
 */
export function spaceJumpCamera(a: ResolvedStop, b: ResolvedStop, u: number): SpaceCamera {
  if (u <= 0) return { ...a.view, up: a.up }
  if (u >= 1) return { ...b.view, up: b.up }
  const flight = globeFlight(a, b, u)
  if (flight) return flight
  const mix = (p: Vec3, q: Vec3) => [0, 1, 2].map((k) => p[k]! + (q[k]! - p[k]!) * u) as Vec3
  const eye = mix(a.view.eye, b.view.eye)
  const target = mix(a.view.target, b.view.target)
  const rise =
    Math.min(JUMP_RISE * dist(a.view.eye, b.view.eye), JUMP_RISE_MAX) * Math.sin(Math.PI * u)
  const back = same(eye, target)
    ? ([0, 0, 1] as Vec3)
    : unit([0, 1, 2].map((k) => eye[k]! - target[k]!) as Vec3)
  return {
    eye: [eye[0] + back[0] * rise, eye[1] + back[1] * rise + rise / 2, eye[2] + back[2] * rise],
    target,
    up: mix(a.up, b.up),
    fov: a.view.fov + (b.view.fov - a.view.fov) * u,
    roll: turnTo(a.view.roll, b.view.roll, u),
  }
}

/** a horizontal direction's angle from −z, positive towards +x (degrees) */
const heading = (v: Vec3) => (Math.atan2(v[0], -v[2]) * 180) / Math.PI

/**
 * The look turned towards the direction of travel by at most `follow` degrees, eased to none
 * at each stop by sin(πu): the road's yaw (3.3), for any path
 */
function followed(eye: Vec3, target: Vec3, travel: Vec3, follow: number, u: number): Vec3 {
  if (Math.hypot(travel[0], travel[2]) < 1e-9) return target
  const look: Vec3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]
  const flat = Math.hypot(look[0], look[2])
  if (flat < 1e-9) return target
  let turn = heading(travel) - heading(look)
  turn = ((((turn + 180) % 360) + 360) % 360) - 180
  const yaw = Math.max(-follow, Math.min(follow, turn)) * Math.sin(Math.PI * u)
  const a = ((heading(look) + yaw) * Math.PI) / 180
  return [eye[0] + flat * Math.sin(a), target[1], eye[2] - flat * Math.cos(a)]
}

/**
 * The camera at driver t over the resolved stops, `at` their path lengths (`pathLengths`,
 * or a road's own gaps). Between stops a and b, u is t − a: the driver is already eased.
 * `follow`: the most degrees the camera turns towards its travel in flight (9.3).
 */
export function spaceCameraAt(
  stops: readonly ResolvedStop[],
  at: number[],
  t: number,
  follow = 0,
): SpaceCamera {
  if (!stops.length)
    return { eye: [0, 0, 1407], target: [0, 0, 0], up: [0, 1, 0], fov: 42, roll: 0 }
  const last = stops.length - 1
  const c = clamp(t, 0, last)
  const i = Math.min(Math.floor(c), Math.max(0, last - 1))
  const u = c - i
  const a = stops[i]!
  if (i === last || u <= 0) return { ...a.view, up: a.up }
  const b = stops[i + 1]!
  if (u >= 1) return { ...b.view, up: b.up }
  const flight = globeFlight(a, b, u)
  if (flight) return flight
  // equal path lengths (a stop whose eye did not move): spread the segment over u alone
  const lengths = at[i + 1]! > at[i]! ? at : stops.map((_, k) => k)
  const eyes = stops.map((s) => s.view.eye)
  const targets = stops.map((s) => s.view.target)
  const up = [0, 1, 2].map((k) => a.up[k]! + (b.up[k]! - a.up[k]!) * u) as Vec3
  const eye = hermite(eyes, lengths, i, u)
  let target = hermite(targets, lengths, i, u)
  if (follow > 0) {
    const e = 1e-4
    const ahead = hermite(eyes, lengths, i, Math.min(1, u + e))
    const behind = hermite(eyes, lengths, i, Math.max(0, u - e))
    target = followed(eye, target, [0, 1, 2].map((k) => ahead[k]! - behind[k]!) as Vec3, follow, u)
  }
  return {
    eye,
    target,
    up,
    fov: a.view.fov + (b.view.fov - a.view.fov) * u,
    roll: turnTo(a.view.roll, b.view.roll, u),
  }
}
