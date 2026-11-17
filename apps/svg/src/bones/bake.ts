// SPDX-License-Identifier: Apache-2.0
// What the exporters need from the bones, as data (docs/spec/svg-bones.md, Save and export).
import { getNodeParentWorldMatrix, invertMatrix } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Keyframe, NodeId } from '../model/types'
import { boneWorldMatrices, IDENTITY, ikBoneIds, isIdentityMatrix, poseAt, setupPose } from './pose'
import type { BoneId, BoneLocal, BoneProject } from './types'

export interface BoneSample extends BoneLocal {
  timeMs: number
}

export type BoneAnimation =
  | ({ kind: 'static' } & BoneLocal)
  /** The bone's own tracks, easing kept; a property without a track keeps its `base` value. */
  | { kind: 'keyframes'; base: BoneLocal; x?: Keyframe[]; y?: Keyframe[]; rotation?: Keyframe[] }
  /** One sample per frame, thinned; for bones driven by IK. */
  | { kind: 'baked'; samples: BoneSample[] }

const ROTATION_TOLERANCE = 0.05
const POSITION_TOLERANCE = 0.01

/** The bone's ancestors and the bone itself, root first; empty for a missing bone. */
export function boneChain(project: BoneProject, boneId: BoneId): BoneId[] {
  const bones = project.bones ?? {}
  const chain: BoneId[] = []
  let current: BoneId | null = bones[boneId] ? boneId : null
  while (current && bones[current] && !chain.includes(current)) {
    chain.unshift(current)
    current = bones[current].parentId
  }
  return chain
}

function frameTimes(fps: number, durationMs: number): number[] {
  if (!(fps > 0) || !(durationMs > 0)) return [0]
  const step = 1000 / fps
  const count = Math.ceil(durationMs / step - 1e-9)
  const times: number[] = []
  for (let frame = 0; frame <= count; frame += 1) times.push(Math.min(frame * step, durationMs))
  return times
}

/** How far a dropped sample may lie from the line between the kept ones. */
export interface ThinTolerance {
  rotation: number
  position: number
}

const BAKE_TOLERANCE: ThinTolerance = {
  rotation: ROTATION_TOLERANCE,
  position: POSITION_TOLERANCE,
}

function reproduces(
  samples: BoneSample[],
  from: number,
  to: number,
  tolerance: ThinTolerance,
): boolean {
  const left = samples[from]
  const right = samples[to]
  const span = right.timeMs - left.timeMs
  for (let index = from + 1; index < to; index += 1) {
    const sample = samples[index]
    const progress = span > 0 ? (sample.timeMs - left.timeMs) / span : 0
    const at = (key: keyof BoneLocal) => left[key] + (right[key] - left[key]) * progress
    if (Math.abs(at('rotation') - sample.rotation) > tolerance.rotation) return false
    if (Math.abs(at('x') - sample.x) > tolerance.position) return false
    if (Math.abs(at('y') - sample.y) > tolerance.position) return false
  }
  return true
}

/** Drops every sample a linear interpolation between the kept ones reproduces within tolerance. */
export function thinSamples(
  samples: BoneSample[],
  tolerance: ThinTolerance = BAKE_TOLERANCE,
): BoneSample[] {
  if (samples.length <= 2) return samples
  const kept = [samples[0]]
  let anchor = 0
  for (let index = 2; index < samples.length; index += 1) {
    if (reproduces(samples, anchor, index, tolerance)) continue
    anchor = index - 1
    kept.push(samples[anchor])
  }
  kept.push(samples.at(-1)!)
  return kept
}

function bakedSamples(
  project: BoneProject,
  boneId: BoneId,
  fps: number,
  durationMs: number,
): BoneSample[] {
  const samples: BoneSample[] = []
  for (const timeMs of frameTimes(fps, durationMs)) {
    const local = poseAt(project, timeMs)[boneId]
    const previous = samples.at(-1)?.rotation ?? local.rotation
    // Whole turns are removed between frames, so the interpolation never spins the long way.
    const rotation = local.rotation + 360 * Math.round((previous - local.rotation) / 360)
    samples.push({ timeMs, x: local.x, y: local.y, rotation })
  }
  return thinSamples(samples)
}

/** How a bone moves over the animation: static, its own keyframes, or baked per frame (IK). */
export function boneAnimation(
  project: BoneProject,
  boneId: BoneId,
  options: { fps: number; durationMs: number },
): BoneAnimation {
  const bone = project.bones?.[boneId]
  if (!bone) return { kind: 'static', x: 0, y: 0, rotation: 0 }
  if (ikBoneIds(project).has(boneId)) {
    return {
      kind: 'baked',
      samples: bakedSamples(project, boneId, options.fps, options.durationMs),
    }
  }
  const animation: Extract<BoneAnimation, { kind: 'keyframes' }> = {
    kind: 'keyframes',
    base: { x: bone.x, y: bone.y, rotation: bone.rotation },
  }
  let animated = false
  for (const track of project.tracks) {
    if (track.boneId !== boneId || track.keyframes.length === 0) continue
    if (track.property !== 'x' && track.property !== 'y' && track.property !== 'rotation') continue
    animation[track.property] = track.keyframes
    animated = true
  }
  return animated ? animation : { kind: 'static', ...animation.base }
}

/** `W(setup)⁻¹`: from artboard space into the bone's setup space. */
export function unbindMatrix(project: BoneProject, boneId: BoneId): Matrix {
  const world = boneWorldMatrices(project, setupPose(project)).get(boneId)
  return (world && invertMatrix(world)) || IDENTITY
}

/**
 * For an attached part inside a transformed group: the static matrices around its bone chain,
 * `before` (`P⁻¹`, outside the chain) and `after` (`P`, inside it), so the chain acts in
 * artboard space. Null when the part is not attached or its parent chain is the identity.
 */
export function groupConjugation(
  project: BoneProject,
  nodeId: NodeId,
): { before: Matrix; after: Matrix } | null {
  if (!project.nodes[nodeId]?.boneId) return null
  const parent = getNodeParentWorldMatrix(project, nodeId)
  if (isIdentityMatrix(parent, 0)) return null
  const inverse = invertMatrix(parent)
  return inverse ? { before: inverse, after: parent } : null
}
