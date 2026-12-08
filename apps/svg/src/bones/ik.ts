// SPDX-License-Identifier: Apache-2.0
// One- and two-bone IK (docs/spec/svg-bones.md, Model). Angles are degrees, clockwise as SVG.
import { applyMatrix, clamp } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Vec2 } from '../model/types'
import type { BoneLocal } from './types'

const EPSILON = 1e-9

function degrees(radians: number): number {
  return (radians * 180) / Math.PI
}

/** `angle` plus whole turns, so it lies within half a turn of `near`. */
function nearest(angle: number, near: number): number {
  return angle + 360 * Math.round((near - angle) / 360)
}

function matrixAngle(matrix: Matrix): number {
  return degrees(Math.atan2(matrix.b, matrix.a))
}

/**
 * The local rotation that points `bone`'s x axis at `target` (artboard space).
 * `parentWorld` is the world matrix of the bone's parent (identity for a root).
 */
export function solveOneBone(parentWorld: Matrix, bone: BoneLocal, target: Vec2): number {
  const pivot = applyMatrix(parentWorld, { x: bone.x, y: bone.y })
  const dx = target.x - pivot.x
  const dy = target.y - pivot.y
  if (Math.hypot(dx, dy) < EPSILON) return bone.rotation
  return nearest(degrees(Math.atan2(dy, dx)) - matrixAngle(parentWorld), bone.rotation)
}

/** The target distance eased toward full `reach` over `softness` (svg-bones.md, Softness). */
export function softDistance(distance: number, reach: number, softness: number): number {
  if (!(softness > 0)) return distance
  const start = reach - softness
  if (distance <= start) return distance
  if (distance >= reach + softness) return reach
  const rest = 1 - (distance - start) / (2 * softness)
  return start + softness * (1 - rest * rest)
}

/** `fk + mix·(ik − fk)`; `ik` is already the turn nearest `fk`, so this is the short way. */
export function mixRotation(fk: number, ik: number, mix: number): number {
  if (mix >= 1) return ik
  if (mix <= 0) return fk
  return fk + mix * (ik - fk)
}

/**
 * Local rotations of a two-bone chain `[a, b]` whose tip (`lengthB` along `b`) reaches for
 * `target`. `l1` is `b`'s offset from `a`'s origin; the offset's angle is compensated.
 * Out of reach the limb is straight toward the target; zero lengths return the pose as is.
 */
export function solveTwoBone(
  parentWorld: Matrix,
  a: BoneLocal,
  b: BoneLocal,
  lengthB: number,
  target: Vec2,
  bend: 1 | -1,
  softness = 0,
): { a: number; b: number } {
  const l1 = Math.hypot(b.x, b.y)
  const l2 = Math.abs(lengthB)
  if (l1 < EPSILON || l2 < EPSILON) return { a: a.rotation, b: b.rotation }

  const parentAngle = matrixAngle(parentWorld)
  const offsetAngle = degrees(Math.atan2(b.y, b.x))
  const pivot = applyMatrix(parentWorld, { x: a.x, y: a.y })
  const dx = target.x - pivot.x
  const dy = target.y - pivot.y
  const reach = Math.hypot(dx, dy)
  // Toward the target, or along the upper segment as it is when the target is on the pivot.
  const base =
    reach < EPSILON ? parentAngle + a.rotation + offsetAngle : degrees(Math.atan2(dy, dx))
  const distance = clamp(softDistance(reach, l1 + l2, softness), Math.abs(l1 - l2), l1 + l2)

  // Law of cosines: the angle at the pivot and the inner angle at the elbow.
  const atPivot =
    distance < EPSILON
      ? 0
      : degrees(
          Math.acos(clamp((l1 * l1 + distance * distance - l2 * l2) / (2 * l1 * distance), -1, 1)),
        )
  const atElbow = degrees(
    Math.acos(clamp((l1 * l1 + l2 * l2 - distance * distance) / (2 * l1 * l2), -1, 1)),
  )

  const upper = base + bend * atPivot
  const lower = upper - bend * (180 - atElbow)
  const worldA = upper - offsetAngle
  return {
    a: nearest(worldA - parentAngle, a.rotation),
    b: nearest(lower - worldA, b.rotation),
  }
}
