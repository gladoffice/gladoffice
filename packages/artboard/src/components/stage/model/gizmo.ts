// SPDX-License-Identifier: Apache-2.0
// The 3D object's gizmo (docs/spec/slides-stage.md, 4.2 and 4.4): what a drag on each handle
// does to the pose. Points are page px; pure.
import type { ModelPose } from '../../../types-stage'

/** move: inside the sphere; size: the corner square; turn-x/y: the meridian and equator; turn-z: the ring */
export type GizmoHandle = 'move' | 'size' | 'turn-x' | 'turn-y' | 'turn-z'

/** degrees of turn per page px dragged along the equator or the meridian */
const TURN_PER_PX = 0.5
/** the smallest size the handle leaves, page px */
export const MIN_SIZE = 8

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const angle = (pose: ModelPose, p: { x: number; y: number }) =>
  (Math.atan2(p.y - pose.y, p.x - pose.x) * 180) / Math.PI

/** the pose after dragging `handle` from `from` to `to` (both page px), from `pose` */
export function dragPose(
  handle: GizmoHandle,
  pose: ModelPose,
  from: { x: number; y: number },
  to: { x: number; y: number },
): ModelPose {
  const dx = to.x - from.x
  const dy = to.y - from.y
  switch (handle) {
    case 'move':
      return { ...pose, x: pose.x + dx, y: pose.y + dy }
    case 'size':
      return { ...pose, size: Math.max(MIN_SIZE, 2 * Math.hypot(to.x - pose.x, to.y - pose.y)) }
    case 'turn-y':
      return { ...pose, ry: wrap(pose.ry + dx * TURN_PER_PX) }
    case 'turn-x':
      return { ...pose, rx: wrap(pose.rx + dy * TURN_PER_PX) }
    case 'turn-z':
      // the frame's y runs down: a clockwise drag on screen turns the object clockwise
      return { ...pose, rz: wrap(pose.rz - (angle(pose, to) - angle(pose, from))) }
  }
}
