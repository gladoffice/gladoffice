// SPDX-License-Identifier: Apache-2.0
// What the exporters need from the bones, as data (docs/spec/svg-bones.md, Save and export).
import {
  applyMatrix,
  getNodeParentWorldMatrix,
  getNodeWorldBBox,
  getNodeWorldMatrix,
  invertMatrix,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Keyframe, NodeId } from '../model/types'
import {
  boneWorldMatrices,
  drawnMatrix,
  nodeChain,
  IDENTITY,
  ikBoneIds,
  isIdentityMatrix,
  poseAt,
  setupPose,
} from './pose'
import type { BoneWorlds } from './pose'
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
export function thinSamples(samples: BoneSample[], tolerance: ThinTolerance): BoneSample[] {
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

/**
 * How far an exported part may lie from where the editor draws it, at any frame, from the
 * thinning of baked bones (svg-bones.md, Save and export).
 */
export const PART_ERROR = 0.2

/**
 * Each baked bone's tolerance, so that a drawn part moves at most `PART_ERROR` in all: a part's
 * error is the sum over the baked bones of its chain of `reach · Δrotation + √2 · Δposition`
 * (`reach`: the farthest the part's box gets from that bone's pivot over the frames). Each
 * bone takes an equal share for the longest such chain it is in, half for its rotation and
 * half for its position, or all for its rotation when its position never changes (`still`).
 * A bone with no part below it is free to turn.
 */
function bakeTolerances(
  project: BoneProject,
  baked: Set<BoneId>,
  still: Set<BoneId>,
  frames: BoneWorlds[],
): Map<BoneId, ThinTolerance> {
  const reach = new Map<BoneId, number>()
  const depth = new Map<BoneId, number>()
  for (const part of Object.values(project.nodes)) {
    if (!part.boneId) continue
    // the baked bones that move it: its own bone's chain and those of attached groups around it
    const chain = [
      ...new Set(
        nodeChain(project, part.id).flatMap((id) => {
          const boneId = project.nodes[id]!.boneId
          return boneId ? boneChain(project, boneId).filter((bone) => baked.has(bone)) : []
        }),
      ),
    ]
    const unbound = invertMatrix(getNodeWorldMatrix(project, part.id))
    if (chain.length === 0 || !unbound) continue
    const box = getNodeWorldBBox(project, part.id)
    const corners = [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x, y: box.y + box.height },
      { x: box.x + box.width, y: box.y + box.height },
    ]
    for (const worlds of frames) {
      const drawn = multiplyMatrices(drawnMatrix(project, part.id, worlds), unbound)
      const points = corners.map((corner) => applyMatrix(drawn, corner))
      for (const id of chain) {
        const pivot = worlds.now.get(id)!
        for (const point of points) {
          const distance = Math.hypot(point.x - pivot.e, point.y - pivot.f)
          if (distance > (reach.get(id) ?? 0)) reach.set(id, distance)
        }
      }
    }
    for (const id of chain) depth.set(id, Math.max(depth.get(id) ?? 0, chain.length))
  }
  const result = new Map<BoneId, ThinTolerance>()
  for (const id of baked) {
    const share = PART_ERROR / (depth.get(id) ?? 1)
    const turning = still.has(id) ? share : share / 2
    const distance = reach.get(id) ?? 0
    result.set(id, {
      rotation: distance > 0 ? (turning / distance) * (180 / Math.PI) : Infinity,
      position: (share - turning) / Math.SQRT2,
    })
  }
  return result
}

/** The baked bones' thinned samples of one project and timing (the exporters ask per bone). */
const bakeCache = new WeakMap<BoneProject, { key: string; samples: Map<BoneId, BoneSample[]> }>()

function bakedSamples(
  project: BoneProject,
  boneId: BoneId,
  fps: number,
  durationMs: number,
): BoneSample[] {
  const key = `${fps}/${durationMs}`
  const cached = bakeCache.get(project)
  if (cached?.key === key) return cached.samples.get(boneId) ?? []
  const baked = ikBoneIds(project)
  const times = frameTimes(fps, durationMs)
  const setup = boneWorldMatrices(project, setupPose(project))
  const poses = times.map((timeMs) => poseAt(project, timeMs))
  const frames = poses.map((pose) => ({ now: boneWorldMatrices(project, pose), setup }))
  const samples = new Map<BoneId, BoneSample[]>()
  for (const id of baked) {
    const own: BoneSample[] = []
    poses.forEach((pose, index) => {
      const local = pose[id]
      if (!local) return
      const previous = own.at(-1)?.rotation ?? local.rotation
      // Whole turns are removed between frames, so the interpolation never spins the long way.
      const rotation = local.rotation + 360 * Math.round((previous - local.rotation) / 360)
      own.push({ timeMs: times[index]!, x: local.x, y: local.y, rotation })
    })
    samples.set(id, own)
  }
  const still = new Set(
    [...samples]
      .filter(([, own]) => own.every((sample) => sample.x === own[0]!.x && sample.y === own[0]!.y))
      .map(([id]) => id),
  )
  const tolerances = bakeTolerances(project, baked, still, frames)
  for (const [id, own] of samples) samples.set(id, thinSamples(own, tolerances.get(id)!))
  bakeCache.set(project, { key, samples })
  return samples.get(boneId) ?? []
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
