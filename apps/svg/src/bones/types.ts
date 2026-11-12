// SPDX-License-Identifier: Apache-2.0
// The bone model of docs/spec/svg-bones.md (Model). The optional fields on nodes, tracks and
// the project move into `model/types.ts` later; then these aliases collapse to the model types.
import type { AnimTrack, NodeId, Project, SceneNode } from '../model/types'

export type BoneId = string

export interface Bone {
  id: BoneId
  name: string
  parentId: BoneId | null
  /** origin (the pivot) in the parent bone's space; a root bone's is in artboard space */
  x: number
  y: number
  /** degrees, clockwise as SVG, relative to the parent bone */
  rotation: number
  /** from the pivot along the bone's x axis; 0 for a target or a pure pivot */
  length: number
}

export interface IkConstraint {
  id: string
  name: string
  /** the chain, parent first: one bone (aims at the target) or two (a limb) */
  boneIds: [BoneId] | [BoneId, BoneId]
  /** a bone whose origin the chain's tip reaches for; never inside the chain */
  targetId: BoneId
  /** which way a two-bone chain bends */
  bend: 1 | -1
}

/** A node that may be attached to a bone. */
export type BoneNode = SceneNode & { boneId?: BoneId }

/** A track that may animate a bone (then `nodeId` is '' and unused). */
export type BoneTrack = AnimTrack & { boneId?: BoneId }

/** The part of a project the bone module reads and writes. */
export type BoneProject = Omit<Project, 'nodes' | 'tracks'> & {
  nodes: Record<NodeId, BoneNode>
  tracks: BoneTrack[]
  bones?: Record<BoneId, Bone>
  /** root bones and each bone's children are ordered by this list (display order) */
  boneOrder?: BoneId[]
  ik?: IkConstraint[]
}

/** A bone's animatable local values. */
export interface BoneLocal {
  x: number
  y: number
  rotation: number
}

/** Local values per bone at one moment. */
export type Pose = Record<BoneId, BoneLocal>
