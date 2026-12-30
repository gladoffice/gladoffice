// SPDX-License-Identifier: Apache-2.0
// The bone model of docs/spec/svg-bones.md (Model) lives in `model/types.ts`; these names are
// what the bone module reads.
import type { AnimTrack, BoneId, Project, SceneNode } from '../model/types'

export type { Bone, BoneId, IkConstraint } from '../model/types'

/** A node that may be attached to a bone. */
export type BoneNode = SceneNode

/** A track that may animate a bone (then `nodeId` is '' and unused). */
export type BoneTrack = AnimTrack

/** The project, as the bone module reads and writes it. */
export type BoneProject = Project

/** Where a bone lies in its parent's space. */
export interface BonePlace {
  x: number
  y: number
  rotation: number
}

/** A bone's animatable local values. */
export interface BoneLocal extends BonePlace {
  /** the stretch along the bone's own axis; absent: 1 (svg-bones.md, Stretch) */
  scaleX?: number
}

/** Local values per bone at one moment. */
export type Pose = Record<BoneId, BoneLocal>

/** Values that replace the sampled ones for some bones (a pose preview). */
export type PosePatch = Record<BoneId, Partial<BoneLocal>>
