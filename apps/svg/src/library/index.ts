// SPDX-License-Identifier: Apache-2.0
// `@gladoffice/svg/library`: the standard rigs and their motions (docs/spec/svg-asset-library.md,
// sections 6 and 10). The JSON files here are the one copy; the asset checker
// (tools/svg-assets) reads them by path. Loaded with the SVG editor or on use, never in an
// initial bundle.
import humanoidMotions from './motions/humanoid-v1.json'
import quadrupedMotions from './motions/quadruped-v1.json'
import humanoid from './rigs/humanoid-v1.json'
import quadruped from './rigs/quadruped-v1.json'

/** The namespace of an asset's `<gladoffice:asset>` metadata element. */
export const ASSET_NAMESPACE = 'https://gladoffice.com/ns/svg-asset/1'

/** Bone rotations in degrees relative to the setup pose, plus `<bone>.x` and `<bone>.y` shifts (section 6, Poses). */
export type PoseValues = Record<string, number>

export interface RigBone {
  parent: string | null
  required: boolean
  parts: boolean
  dir?: number
  tol?: number
  dirFront?: number
  tolFront?: number
  next?: string
  tip?: boolean
}

export interface RigIk {
  id: string
  bones: [string, string]
  target: string
  bend: 'knee-forward' | 'elbow-back'
}

export interface RigPose {
  views: string[]
  bones: PoseValues
  bonesFront?: PoseValues
  /** the foot (or paw) bones on the ground in this pose (the checker's `contact` rule) */
  contact?: string[]
  'hips.x'?: number
  'hips.y'?: number
  'body.x'?: number
  'body.y'?: number
}

export interface Rig {
  id: string
  views: string[]
  bones: Record<string, RigBone>
  ik: RigIk[]
  poses: Record<string, RigPose>
}

export interface MotionKey {
  /** ms from the start of the cycle */
  time: number
  /** a standard pose of the rig (the asset's overrides applied) */
  pose?: string
  /** values on top of the pose */
  values?: PoseValues
  /** values on top of the pose in the front view */
  valuesFront?: PoseValues
  /** the foot (or paw) bones on the ground at this key */
  contact?: string[]
  /** how the values travel to the next key; `smooth` by default */
  ease?: 'smooth' | 'linear' | 'inOut' | 'hold'
}

export interface Motion {
  views: string[]
  /** one cycle (loop) or the whole motion (once), in ms */
  duration: number
  loop: boolean
  /** the keys are the first half of the cycle; the second half repeats them with -l and -r swapped */
  mirror?: boolean
  /** the character moves forward at the speed its planted feet give */
  travel?: boolean
  keys: MotionKey[]
}

export interface MotionLibrary {
  rig: string
  motions: Record<string, Motion>
}

export const RIGS: Record<string, Rig> = {
  'humanoid-v1': humanoid as unknown as Rig,
  'quadruped-v1': quadruped as unknown as Rig,
}

export const MOTIONS: Record<string, MotionLibrary> = {
  'humanoid-v1': humanoidMotions as unknown as MotionLibrary,
  'quadruped-v1': quadrupedMotions as unknown as MotionLibrary,
}
