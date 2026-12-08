// SPDX-License-Identifier: Apache-2.0
// Blending a library motion with the keys already there (docs/spec/svg-asset-library.md, 10,
// Blending): the mask, the crossfade weight and the per-bone blend, all baked by applyMotion
// into ordinary keyframes. Pure.
import { mirrorId } from '@gladoffice/artboard/rig'
import { validIk } from '../bones/pose'
import type { BoneLocal } from '../bones/types'
import type { Project } from '../model/types'
import { MOTIONS, type Rig } from './index'

/** How a motion meets the keys already there; nothing given replaces them in its span. */
export interface MotionBlend {
  /** ms over which the motion takes over from the earlier keys (and hands back at a once motion's end) */
  crossfade?: number
  /** a mask the rig names (`upperBody`, `lowerBody`) or rig bone ids; default every rig bone */
  mask?: string | readonly string[]
  /** add the motion's offsets from the setup pose to the earlier keys instead of replacing them */
  additive?: boolean
  /** 0 to 1, default 1: how far toward the motion, or the factor on an additive layer's offsets */
  weight?: number
}

/** The rig's bones a motion writes under `mask` (all without one), each IK limb whole. */
export function maskedBones(rig: Rig, project: Project, mask?: MotionBlend['mask']): Set<string> {
  const bones = project.bones ?? {}
  const listed =
    mask === undefined
      ? Object.keys(rig.bones)
      : typeof mask === 'string'
        ? (rig.masks?.[mask] ?? [])
        : mask
  const result = new Set(listed.filter((id) => bones[id] && rig.bones[id]))
  for (const constraint of validIk(project))
    if (constraint.boneIds.some((id) => result.has(id)))
      for (const id of constraint.boneIds) result.add(id)
  return result
}

/** The feet (or paws) any motion of the rig plants: a limb ending above one is a leg. */
export function rigFeet(rigId: string): Set<string> {
  const listed = Object.values(MOTIONS[rigId]?.motions ?? {}).flatMap((motion) =>
    motion.keys.flatMap((key) => key.contact ?? []),
  )
  return new Set(listed.flatMap((id) => [id, mirrorId(id)]))
}

const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))

/**
 * The motion's weight over its span [start, end]: `weight`, eased in over the crossfade (at
 * most half the span) and, when `handBack`, eased out over its last stretch as long.
 */
export function blendWeight(blend: MotionBlend, start: number, end: number, handBack: boolean) {
  const weight = Math.min(1, Math.max(0, blend.weight ?? 1))
  const window = Math.min(Math.max(0, blend.crossfade ?? 0), (end - start) / 2)
  const at = (time: number) =>
    window > 0
      ? weight *
        Math.min(smooth((time - start) / window), handBack ? smooth((end - time) / window) : 1)
      : weight
  return { at, window }
}

/** The angle `w` of the way from `a` to `b`, the shorter way round. */
export function blendAngle(a: number, b: number, w: number): number {
  if (w >= 1) return b
  if (w <= 0) return a
  const d = b - a - 360 * Math.round((b - a) / 360)
  return a + d * w
}

export const lerp = (a: number, b: number, w: number) => (w >= 1 ? b : w <= 0 ? a : a + (b - a) * w)

/** A bone `w` of the way from the base to the motion (rotation the shorter way). */
export function blendLocal(base: BoneLocal, motion: BoneLocal, w: number): BoneLocal {
  if (w >= 1) return motion
  if (w <= 0) return base
  return {
    x: lerp(base.x, motion.x, w),
    y: lerp(base.y, motion.y, w),
    rotation: blendAngle(base.rotation, motion.rotation, w),
  }
}

/** The base plus the motion's offset from `rest`, times `w`. */
export function addLocal(base: BoneLocal, motion: BoneLocal, rest: BoneLocal, w: number) {
  return {
    x: base.x + w * (motion.x - rest.x),
    y: base.y + w * (motion.y - rest.y),
    rotation: base.rotation + w * (motion.rotation - rest.rotation),
  }
}
