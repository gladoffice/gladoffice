// SPDX-License-Identifier: Apache-2.0
/**
 * A space object's pose at any driver value (docs/spec/fly-through.md, 9.4): its pose per
 * stop (absent: the previous stop's), and between two stops the arriving stop's motion, as a
 * 3D object's (3.2): straight, spin, bounce, burst. Pure, no DOM.
 */
import type { SpaceObject, SpacePose, Vec3 } from '../../types-fly-through-space'
import type { SpaceFlyThrough } from '../../types-fly-through'
import { mul, scale, translate, type Mat4 } from '@gladoffice/scene3d-core/mat4'
import { span } from '../kind'
import type { Track } from '../track'
import { UNIT_HEIGHT } from '../road/camera'
import { axisQ, BOUNCE_ARC, mulQ, quatOfPose, slerp, SQUASH_SPAN, type Quat } from '../model/motion'

/** an object of scale 1 stands as tall as a board: its bounding sphere 1080 units across */
export const OBJECT_SIZE = UNIT_HEIGHT

/** the first Earth's radius at stop `index`, units (a globe stop's altitude is above it); null: no Earth */
export function earthRadiusAt(space: SpaceFlyThrough, track: Track, index: number): number | null {
  const earth = space.objects?.find(({ body }) => body === 'earth')
  if (!earth) return null
  return (OBJECT_SIZE / 2) * (objectPoses(earth, track)[index]?.scale ?? earth.pose.scale ?? 1)
}

/** a pose on its way: `burst` 0 → 1 → 0 while the meshes fly apart; `sx`, `sy` the squash */
export interface MovingSpacePose {
  at: Vec3
  /** the turn as a quaternion [x, y, z, w] */
  quat: Quat
  scale: number
  burst: number
  sx: number
  sy: number
}

const lerp = (a: number, b: number, p: number) => a + (b - a) * p
const quatOf = (turn: Vec3 | undefined): Quat =>
  quatOfPose({ rx: turn?.[0] ?? 0, ry: turn?.[1] ?? 0, rz: turn?.[2] ?? 0 })

/** each stop's pose and the motion arriving there: its own, else the previous stop's */
export function objectPoses(
  object: SpaceObject,
  track: Track,
): (SpacePose & { motion?: string })[] {
  let last: SpacePose & { motion?: string } = object.pose
  return track.stops.map((s, i) => {
    const own = object.poses?.[s.id]
    if (own) last = own
    else if (i > 0) last = { ...last, motion: undefined }
    return last
  })
}

/**
 * The object's pose at driver t. `light` plays burst as straight (2.6); `still` holds its own
 * spin (reduced motion), else it turns `spin` degrees a second of the driver's clock (a
 * second a stop, so a still is repeatable).
 */
export function objectPoseAt(
  object: SpaceObject,
  track: Track,
  t: number,
  opts: { light?: boolean; still?: boolean } = {},
): MovingSpacePose {
  const poses = objectPoses(object, track)
  const spin = (q: Quat) =>
    object.spin && !opts.still ? mulQ(q, axisQ(1, (object.spin * Math.max(0, t)) % 360)) : q
  const rest = (p: SpacePose): MovingSpacePose => ({
    at: p.at,
    quat: spin(quatOf(p.turn)),
    scale: p.scale ?? 1,
    burst: 0,
    sx: 1,
    sy: 1,
  })
  if (!poses.length) return rest(object.pose)
  // a jump moves the object straight from its leaving pose to its arriving one (11.1)
  const { a, b, u: p } = span(track, t)
  const from = poses[a]!
  const to = poses[b]!
  if (p === 0 || p === 1) return rest(p === 1 ? to : from)
  const motion = to.motion ?? 'straight'
  let quat = slerp(quatOf(from.turn), quatOf(to.turn), p)
  // one whole turn about the vertical, on top of the straight one
  if (motion === 'spin') quat = mulQ(axisQ(1, 360 * p), quat)
  const pose: MovingSpacePose = {
    at: [0, 1, 2].map((k) => lerp(from.at[k]!, to.at[k]!, p)) as Vec3,
    quat: spin(quat),
    scale: lerp(from.scale ?? 1, to.scale ?? 1, p),
    burst: 0,
    sx: 1,
    sy: 1,
  }
  if (motion === 'bounce') {
    // world y is up: the arc rises
    pose.at[1] += BOUNCE_ARC * UNIT_HEIGHT * Math.sin(Math.PI * p)
    if (p > 1 - SQUASH_SPAN) {
      const s = Math.sin((Math.PI * (p - (1 - SQUASH_SPAN))) / SQUASH_SPAN)
      pose.sx = 1 + 0.05 * s
      pose.sy = 1 - 0.1 * s
    }
  }
  if (motion === 'burst' && !opts.light) pose.burst = Math.sin(Math.PI * p)
  return pose
}

/** a quaternion [x, y, z, w] as a column-major turn matrix */
function quatMatrix([x, y, z, w]: Quat): Mat4 {
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y + z * w),
    2 * (x * z - y * w),
    0,
    2 * (x * y - z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z + x * w),
    0,
    2 * (x * z + y * w),
    2 * (y * z - x * w),
    1 - 2 * (x * x + y * y),
    0,
    0,
    0,
    0,
    1,
  ]
}

/**
 * An object's model matrix at a moving pose (column-major, three.js `Matrix4.fromArray`): its
 * model's sphere (`center`, `radius` in model units) centred on `at`, as tall as `scale`
 * boards, turned, and squashed along the world's x and y about its centre
 */
export function objectMatrix(
  pose: MovingSpacePose,
  bounds: { center: Vec3; radius: number },
): Mat4 {
  const k = (OBJECT_SIZE * pose.scale) / (2 * Math.max(1e-9, bounds.radius))
  const [cx, cy, cz] = bounds.center
  let m = mul(
    translate(pose.at),
    mul(quatMatrix(pose.quat), mul(scale([k, k, k]), translate([-cx, -cy, -cz]))),
  )
  if (pose.sx !== 1 || pose.sy !== 1) {
    const [x, y, z] = pose.at
    m = mul(
      translate([x, y, z]),
      mul(scale([pose.sx, pose.sy, 1]), mul(translate([-x, -y, -z]), m)),
    )
  }
  return m
}
