// SPDX-License-Identifier: Apache-2.0
/**
 * The space camera's path (docs/spec/slides-stage.md, 9.3): the stops' eyes and targets as
 * Hermite curves with Catmull-Rom tangents over the path's length, so the camera is smooth
 * through every stop and rests at each. Pure and Node-safe.
 */
import type { Vec3 } from '../../types-stage-space'
import type { ResolvedStop } from './resolve'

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

/** the shortest turn from angle a to b, degrees, at u */
const angle = (a: number, b: number, u: number) => a + (((((b - a) % 360) + 540) % 360) - 180) * u

/**
 * The camera at driver t over the resolved stops, `at` their path lengths (`pathLengths`,
 * or a road's own gaps). Between stops a and b, u is t − a: the driver is already eased.
 */
export function spaceCameraAt(
  stops: readonly ResolvedStop[],
  at: number[],
  t: number,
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
  // equal path lengths (a stop whose eye did not move): spread the segment over u alone
  const lengths = at[i + 1]! > at[i]! ? at : stops.map((_, k) => k)
  const eyes = stops.map((s) => s.view.eye)
  const targets = stops.map((s) => s.view.target)
  const up = [0, 1, 2].map((k) => a.up[k]! + (b.up[k]! - a.up[k]!) * u) as Vec3
  return {
    eye: hermite(eyes, lengths, i, u),
    target: hermite(targets, lengths, i, u),
    up,
    fov: a.view.fov + (b.view.fov - a.view.fov) * u,
    roll: angle(a.view.roll, b.view.roll, u),
  }
}
