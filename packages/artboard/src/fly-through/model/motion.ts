// SPDX-License-Identifier: Apache-2.0
// The 3D object's pose at any driver value (docs/spec/fly-through.md, 3.2): pure, no DOM.
// Positions and sizes interpolate by the eased progress the driver already holds; turns go
// by slerp of the two stops' quaternions.
import { mulberry32 } from '../../animation/random'
import type { ModelPose, FlyThroughMotion } from '../../types-fly-through'
import { span } from '../kind'
import type { Track } from '../track'

/** a pose on its way: `burst` 0 → 1 → 0 while the meshes fly apart; `sx`, `sy` the squash */
export interface MovingPose extends ModelPose {
  burst: number
  sx: number
  sy: number
}

export type Quat = [number, number, number, number]

const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const lerp = (a: number, b: number, p: number) => a + (b - a) * p
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** the first stop's pose when none is set: centred, 60 % of the frame's height, three-quarter */
export function defaultPose(frame: { width: number; height: number }): ModelPose {
  return {
    x: frame.width / 2,
    y: frame.height / 2,
    size: frame.height * 0.6,
    rx: 15,
    ry: -30,
    rz: 0,
  }
}

/** each stop's pose: its own, else the previous stop's, else the default */
export function stopPoses(track: Track): ModelPose[] {
  let last = defaultPose(track)
  return track.stops.map((s) => (last = s.stop.pose ?? last))
}

/** a ⊗ b */
export const mulQ = ([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
]
export const axisQ = (axis: 0 | 1 | 2, degrees: number): Quat => {
  const q: Quat = [0, 0, 0, Math.cos(rad(degrees) / 2)]
  q[axis] = Math.sin(rad(degrees) / 2)
  return q
}

/** the pose's turn as a quaternion [x, y, z, w]: X first, then Y, then Z, about the fixed axes */
export const quatOfPose = (p: Pick<ModelPose, 'rx' | 'ry' | 'rz'>): Quat =>
  mulQ(axisQ(2, p.rz), mulQ(axisQ(1, p.ry), axisQ(0, p.rx)))

/** the shortest turn from a to b at p */
export function slerp(a: Quat, b: Quat, p: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const to = (dot < 0 ? b.map((v) => -v) : [...b]) as Quat
  dot = Math.abs(dot)
  if (dot > 0.9995) {
    const q = a.map((v, i) => lerp(v, to[i]!, p)) as Quat
    const n = Math.hypot(...q)
    return q.map((v) => v / n) as Quat
  }
  const theta = Math.acos(dot)
  const wa = Math.sin((1 - p) * theta) / Math.sin(theta)
  const wb = Math.sin(p * theta) / Math.sin(theta)
  return a.map((v, i) => v * wa + to[i]! * wb) as Quat
}

/** the angles (X then Y then Z about the fixed axes) of a quaternion */
function anglesOf([x, y, z, w]: Quat): Pick<ModelPose, 'rx' | 'ry' | 'rz'> {
  // the rotation matrix's entries the angles are read from (R = Rz · Ry · Rx)
  const m11 = 1 - 2 * (y * y + z * z)
  const m12 = 2 * (x * y - z * w)
  const m21 = 2 * (x * y + z * w)
  const m22 = 1 - 2 * (x * x + z * z)
  const m31 = 2 * (x * z - y * w)
  const m32 = 2 * (y * z + x * w)
  const m33 = 1 - 2 * (x * x + y * y)
  const ry = deg(Math.asin(-clamp(m31, -1, 1)))
  if (Math.abs(m31) < 0.9999999)
    return { rx: deg(Math.atan2(m32, m33)), ry, rz: deg(Math.atan2(m21, m11)) }
  return { rx: 0, ry, rz: deg(Math.atan2(-m12, m22)) }
}

/** the bounce's arc, a share of the frame's height, and the share of the move it lands over */
export const BOUNCE_ARC = 0.35
export const SQUASH_SPAN = 0.12

/**
 * The object's pose at driver t: the stops' poses at rest, the arriving stop's motion between
 * two. The light mode (docs/spec/fly-through.md, 2.6) plays `burst` as `straight`.
 */
export function poseAt(track: Track, t: number, opts: { light?: boolean } = {}): MovingPose {
  const poses = stopPoses(track)
  if (poses.length === 0) return { ...defaultPose(track), burst: 0, sx: 1, sy: 1 }
  // on a jump view the whole jump is one move: the shortest slerp from pose a to pose b (11.1)
  const { a, b, u: p } = span(track, t)
  const from = poses[a]!
  const to = poses[b]!
  if (p === 0 || p === 1) return { ...(p === 1 ? to : from), burst: 0, sx: 1, sy: 1 }
  const motion: FlyThroughMotion = track.stops[b]!.stop.motion ?? 'straight'
  let turn = slerp(quatOfPose(from), quatOfPose(to), p)
  // one whole turn about the vertical, on top of the straight one
  if (motion === 'spin') turn = mulQ(axisQ(1, 360 * p), turn)
  const pose: MovingPose = {
    x: lerp(from.x, to.x, p),
    y: lerp(from.y, to.y, p),
    size: lerp(from.size, to.size, p),
    ...anglesOf(turn),
    burst: 0,
    sx: 1,
    sy: 1,
  }
  if (motion === 'bounce') {
    pose.y -= BOUNCE_ARC * track.height * Math.sin(Math.PI * p)
    if (p > 1 - SQUASH_SPAN) {
      const s = Math.sin((Math.PI * (p - (1 - SQUASH_SPAN))) / SQUASH_SPAN)
      pose.sx = 1 + 0.05 * s
      pose.sy = 1 - 0.1 * s
    }
  }
  if (motion === 'burst' && !opts.light) pose.burst = Math.sin(Math.PI * p)
  return pose
}

/** how far the meshes fly at the burst's peak, in the object's radii */
export const BURST_DISTANCE = 1.5

/** each mesh's seeded turn at the burst's peak: a unit axis and degrees (90–270 either way) */
export function burstTurns(
  seed: number,
  count: number,
): { axis: [number, number, number]; angle: number }[] {
  const random = mulberry32(seed)
  return Array.from({ length: count }, () => {
    // a uniform direction on the sphere
    const z = random() * 2 - 1
    const a = random() * Math.PI * 2
    const r = Math.sqrt(1 - z * z)
    const angle = (90 + random() * 180) * (random() < 0.5 ? -1 : 1)
    return { axis: [r * Math.cos(a), r * Math.sin(a), z], angle }
  })
}
