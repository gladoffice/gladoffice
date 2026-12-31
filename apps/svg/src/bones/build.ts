// SPDX-License-Identifier: Apache-2.0
// The bone edits that opening a rigged asset takes, apart from ./edit.ts so that the editor's
// first open does without the rest (docs/spec/svg-editor.md, Lazy).
import { applyMatrix, invertMatrix } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Vec2 } from '../model/types'
import { boneWorldMatrices, IDENTITY, setupPose } from './pose'
import type { Bone, BoneId, BoneProject, IkConstraint } from './types'

/** A Bone-tool drag that starts this close (screen pixels) to the selected bone's tip starts at the tip. */
export const BONE_TIP_SNAP_PX = 8

export function setupWorld(project: BoneProject): Map<BoneId, Matrix> {
  return boneWorldMatrices(project, setupPose(project))
}

export function matrixAngle(matrix: Matrix): number {
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
}

/** The tip of a bone in the setup pose, in artboard space (for snapping a new child to it). */
export function boneTip(project: BoneProject, boneId: BoneId): Vec2 | null {
  const bone = project.bones?.[boneId]
  const world = setupWorld(project).get(boneId)
  return bone && world ? applyMatrix(world, { x: bone.length, y: 0 }) : null
}

/** A bone from `from` (its pivot) to `to` (its tip), both in artboard space. */
export function addBone(
  project: BoneProject,
  bone: { id: BoneId; name: string; parentId: BoneId | null; from: Vec2; to: Vec2 },
): BoneProject {
  const bones = project.bones ?? {}
  const parentId = bone.parentId && bones[bone.parentId] ? bone.parentId : null
  const parentWorld = (parentId && setupWorld(project).get(parentId)) || IDENTITY
  const pivot = applyMatrix(invertMatrix(parentWorld) ?? IDENTITY, bone.from)
  const dx = bone.to.x - bone.from.x
  const dy = bone.to.y - bone.from.y
  const length = Math.hypot(dx, dy)
  const rotation =
    length === 0 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI - matrixAngle(parentWorld)
  return {
    ...project,
    bones: {
      ...bones,
      [bone.id]: {
        id: bone.id,
        name: bone.name,
        parentId,
        x: pivot.x,
        y: pivot.y,
        rotation,
        length,
      },
    },
    boneOrder: [...(project.boneOrder ?? []).filter((id) => id !== bone.id), bone.id],
  }
}

/**
 * A constraint for `boneId` and its parent (or the bone alone when it has none or `oneBone`),
 * with a new zero-length root target bone, `<bone> target`, at the chain's tip. The bend
 * follows the limb as drawn, so adding IK moves nothing. Refused when a bone of the chain is
 * already in a constraint.
 */
export function addIk(
  project: BoneProject,
  options: {
    id: string
    targetId: BoneId
    boneId: BoneId
    oneBone?: boolean
    mix?: number
    softness?: number
  },
): BoneProject {
  const bones = project.bones ?? {}
  const bone = bones[options.boneId]
  if (!bone || bones[options.targetId]) return project
  const parentId = !options.oneBone && bone.parentId && bones[bone.parentId] ? bone.parentId : null
  const boneIds: IkConstraint['boneIds'] = parentId ? [parentId, bone.id] : [bone.id]
  const used = new Set((project.ik ?? []).flatMap((constraint) => constraint.boneIds))
  if (boneIds.some((id) => used.has(id))) return project

  const world = setupWorld(project)
  const tip = applyMatrix(world.get(bone.id)!, { x: bone.length, y: 0 })
  let bend: 1 | -1 = 1
  if (parentId) {
    const pivot = applyMatrix(world.get(parentId)!, { x: 0, y: 0 })
    const elbow = applyMatrix(world.get(bone.id)!, { x: 0, y: 0 })
    const cross = (tip.x - pivot.x) * (elbow.y - pivot.y) - (tip.y - pivot.y) * (elbow.x - pivot.x)
    if (cross < 0) bend = -1
  }
  const target: Bone = {
    id: options.targetId,
    name: `${bone.name} target`,
    parentId: null,
    x: tip.x,
    y: tip.y,
    rotation: 0,
    length: 0,
  }
  const next = {
    ...project,
    bones: { ...bones, [target.id]: target },
    boneOrder: [...(project.boneOrder ?? []), target.id],
    ik: [
      ...(project.ik ?? []),
      { id: options.id, name: `${bone.name} IK`, boneIds, targetId: target.id, bend },
    ],
  }
  return setIk(next, options.id, { mix: options.mix, softness: options.softness })
}

/**
 * Sets a constraint's own mix (clamped to 0–1), softness (at least 0, two bones only) and
 * bend; defaults are left out, as files write them (svg-bones.md, Model).
 */
export function setIk(
  project: BoneProject,
  ikId: string,
  settings: { mix?: number; softness?: number; bend?: 1 | -1 },
): BoneProject {
  const ik = project.ik ?? []
  const old = ik.find((constraint) => constraint.id === ikId)
  if (!old) return project
  const { mix: _mix, softness: _softness, ...rest } = old
  const mix = Math.min(1, Math.max(0, settings.mix ?? old.mix ?? 1))
  const softness = old.boneIds.length === 2 ? (settings.softness ?? old.softness ?? 0) : 0
  const next: IkConstraint = {
    ...rest,
    bend: settings.bend ?? old.bend,
    ...(mix < 1 ? { mix } : {}),
    ...(softness > 0 ? { softness } : {}),
  }
  if (next.bend === old.bend && next.mix === old.mix && next.softness === old.softness)
    return project
  return { ...project, ik: ik.map((constraint) => (constraint === old ? next : constraint)) }
}
