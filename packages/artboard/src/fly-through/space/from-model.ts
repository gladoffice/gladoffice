// SPDX-License-Identifier: Apache-2.0
/**
 * A 3D object fly-through as a space (docs/spec/fly-through.md, 3.2 and 9.8): its object becomes
 * one space object, its fixed camera (the eye at the origin looking down −z, fov 30°) every
 * stop's view, its key light the sun, and each pose on the frame (`ModelPose`) a world pose
 * whose model matrix is the 3D object's own (`poseMatrix`) in thousandths of a metre. Pure: the
 * file stays a model.
 */
import type { ModelFlyThrough, SpaceFlyThrough, FlyThroughStop } from '../../types-fly-through'
import type { Track } from '../track'
import type { MovingPose } from '../model/motion'
import { poseMatrix, FLY_THROUGH_FOV } from '../model/pose'
import { quatOfPose } from '../model/motion'
import { OBJECT_SIZE, type MovingSpacePose } from './motion'

/** the space's units a metre of the 3D object's scene (its camera's near plane stays far) */
const UNITS = 1000
/** the one object's id in the space */
export const MODEL_OBJECT = 'model'

/** the 3D object as a space, every stop seen from the fixed camera */
export function spaceOfModel(
  model: ModelFlyThrough,
  track: Track,
): { flyThrough: SpaceFlyThrough; track: Track } {
  const view = {
    eye: [0, 0, 0],
    target: [0, 0, -1],
    fov: FLY_THROUGH_FOV,
  } as FlyThroughStop['view']
  const stops: Record<string, FlyThroughStop> = {}
  const mapped: Track = {
    ...track,
    kind: 'space',
    stops: track.stops.map((s) => {
      const stop: FlyThroughStop = { ...s.stop, view }
      stops[s.id] = stop
      return { ...s, stop }
    }),
  }
  const flyThrough: SpaceFlyThrough = {
    kind: 'space',
    stops,
    ...(model.seed !== undefined ? { seed: model.seed } : {}),
    objects: [
      {
        id: MODEL_OBJECT,
        src: model.src,
        bounds: model.bounds,
        pose: { at: [0, 0, -UNITS] },
      },
    ],
    // the 3D object's key light, from (1, 2, 3) towards its scene
    environment: { light: { sun: [-1, -2, -3] } },
    show: 'fade',
  }
  return { flyThrough, track: mapped }
}

/** a pose on the frame as the object's world pose (its matrix the 3D object's own) */
export function worldPose(
  model: Pick<ModelFlyThrough, 'bounds'>,
  pose: MovingPose,
  frame: { width: number; height: number },
): MovingSpacePose {
  const m = poseMatrix(model, pose, frame)
  const [cx, cy, cz] = model.bounds.center
  // the sphere's centre in the scene, and the scale the matrix gives a model unit
  const at = [0, 1, 2].map(
    (k) => (m[k]! * cx + m[4 + k]! * cy + m[8 + k]! * cz + m[12 + k]!) * UNITS,
  )
  const unit = Math.hypot(m[0]!, m[1]!, m[2]!) * UNITS
  return {
    at: at as MovingSpacePose['at'],
    quat: quatOfPose(pose),
    scale: (2 * model.bounds.radius * unit) / OBJECT_SIZE,
    burst: pose.burst,
    sx: pose.sx,
    sy: pose.sy,
  }
}
