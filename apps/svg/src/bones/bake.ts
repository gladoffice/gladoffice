// SPDX-License-Identifier: Apache-2.0
// What the exporters need from the bones, as data (docs/spec/svg-bones.md, Save and export).
import { sampledProjectAt } from '../engine/apply'
import {
  applyMatrix,
  getNodeOwnBBox,
  getNodeParentWorldMatrix,
  invertMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Keyframe, NodeId, Vec2 } from '../model/types'
import { boneWorldMatrices, IDENTITY, ikBoneIds, isIdentityMatrix, poseAt, setupPose } from './pose'
import type { BoneId, BoneLocal, BoneProject, Pose } from './types'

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

/** An attached node that baked bones move: its group chain, those bones, its own box's corners. */
interface BakedPart {
  chain: NodeId[]
  bones: BoneId[]
  corners: Vec2[]
}

/**
 * Every attached node that a baked bone moves: through its own bone's chain or that of an
 * attached group around it. Parent groups are looked up once.
 */
function bakedParts(project: BoneProject, baked: Set<BoneId>): BakedPart[] {
  const parents = new Map<NodeId, NodeId>()
  for (const node of Object.values(project.nodes))
    if (node.type === 'group') for (const child of node.children) parents.set(child, node.id)
  const parts: BakedPart[] = []
  for (const node of Object.values(project.nodes)) {
    if (!node.boneId) continue
    const chain = [node.id]
    let parent = parents.get(node.id)
    while (parent && !chain.includes(parent)) {
      chain.unshift(parent)
      parent = parents.get(parent)
    }
    const bones = new Set<BoneId>()
    for (const id of chain) {
      const boneId = project.nodes[id]!.boneId
      if (boneId)
        for (const bone of boneChain(project, boneId)) if (baked.has(bone)) bones.add(bone)
    }
    if (bones.size === 0) continue
    const box = getNodeOwnBBox(project, node.id)
    parts.push({
      chain,
      bones: [...bones],
      corners: [
        { x: box.x, y: box.y },
        { x: box.x + box.width, y: box.y },
        { x: box.x, y: box.y + box.height },
        { x: box.x + box.width, y: box.y + box.height },
      ],
    })
  }
  return parts
}

/** A part's box corners as drawn with these bone matrices (as `displayProjectAt` draws them). */
function drawnCorners(
  nodes: BoneProject['nodes'],
  part: BakedPart,
  now: Map<BoneId, Matrix>,
  setupInverse: Map<BoneId, Matrix>,
): Vec2[] {
  let drawn = IDENTITY
  let statics = IDENTITY
  for (const id of part.chain) {
    const node = nodes[id]!
    const own = matrixForTransform(node.transform)
    const current = node.boneId ? now.get(node.boneId) : undefined
    const unbind = node.boneId ? setupInverse.get(node.boneId) : undefined
    const outside = invertMatrix(statics)
    if (current && unbind && outside) {
      const delta = multiplyMatrices(current, unbind)
      drawn = multiplyMatrices(drawn, multiplyMatrices(multiplyMatrices(outside, delta), statics))
    }
    drawn = multiplyMatrices(drawn, own)
    statics = multiplyMatrices(statics, own)
  }
  return part.corners.map((corner) => applyMatrix(drawn, corner))
}

/** The step a bone's local value is nudged by to measure how fast its parts move. */
const NUDGE = 1e-3

/** How fast (px per unit) the parts a bone moves move, at most, per local value. */
type Rates = Record<'rotation' | 'x' | 'y', number>

/**
 * Adds, for each baked bone moving `parts`, how far its parts' corners move per degree and
 * per unit of its local values in this frame's pose (measured, so groups around a part, a
 * bone applied twice and animated groups all count).
 */
function measureRates(
  project: BoneProject,
  nodes: BoneProject['nodes'],
  parts: BakedPart[],
  pose: Pose,
  setupInverse: Map<BoneId, Matrix>,
  rates: Map<BoneId, Rates>,
): void {
  const now = boneWorldMatrices(project, pose)
  const base = parts.map((part) => drawnCorners(nodes, part, now, setupInverse))
  for (const [id, rate] of rates) {
    for (const key of ['rotation', 'x', 'y'] as const) {
      const local = pose[id]!
      const nudged = boneWorldMatrices(project, {
        ...pose,
        [id]: { ...local, [key]: local[key] + NUDGE },
      })
      parts.forEach((part, index) => {
        if (!part.bones.includes(id)) return
        drawnCorners(nodes, part, nudged, setupInverse).forEach((point, corner) => {
          const from = base[index]![corner]!
          rate[key] = Math.max(rate[key], Math.hypot(point.x - from.x, point.y - from.y) / NUDGE)
        })
      })
    }
  }
}

/**
 * Each baked bone's tolerance, so that a drawn part moves at most `PART_ERROR` in all: a part's
 * error is at most the sum over the baked bones that move it of `rate · Δvalue` per local
 * value (`rate`: the fastest its corners move per unit of that value over the frames). Each
 * bone takes an equal share for the most bones any of its parts has, half for its rotation
 * and half for its position, or all for its rotation when its position never changes
 * (`still`). A bone that moves no part is free.
 */
function bakeTolerances(
  baked: Set<BoneId>,
  parts: BakedPart[],
  rates: Map<BoneId, Rates>,
  still: Set<BoneId>,
): Map<BoneId, ThinTolerance> {
  const depth = new Map<BoneId, number>()
  for (const part of parts)
    for (const id of part.bones) depth.set(id, Math.max(depth.get(id) ?? 0, part.bones.length))
  const result = new Map<BoneId, ThinTolerance>()
  for (const id of baked) {
    const rate = rates.get(id)
    const share = PART_ERROR / (depth.get(id) ?? 1)
    const turning = still.has(id) ? share : share / 2
    const sliding = rate ? rate.x + rate.y : 0
    result.set(id, {
      rotation: rate && rate.rotation > 0 ? turning / rate.rotation : Infinity,
      position: sliding > 0 ? (share - turning) / sliding : Infinity,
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
  const setupInverse = new Map(
    [...boneWorldMatrices(project, setupPose(project))].map(([id, world]) => [
      id,
      invertMatrix(world) ?? IDENTITY,
    ]),
  )
  const parts = bakedParts(project, baked)
  const rates = new Map<BoneId, Rates>()
  for (const part of parts) for (const id of part.bones) rates.set(id, { rotation: 0, x: 0, y: 0 })
  const animatedNodes = project.tracks.some(
    (track) => track.boneId === undefined && track.keyframes.length > 0,
  )
  // one frame at a time: only the baked bones' samples are kept
  const samples = new Map<BoneId, BoneSample[]>([...baked].map((id) => [id, []]))
  for (const timeMs of frameTimes(fps, durationMs)) {
    const pose = poseAt(project, timeMs)
    for (const [id, own] of samples) {
      const local = pose[id]
      if (!local) continue
      const previous = own.at(-1)?.rotation ?? local.rotation
      // Whole turns are removed between frames, so the interpolation never spins the long way.
      const rotation = local.rotation + 360 * Math.round((previous - local.rotation) / 360)
      own.push({ timeMs, x: local.x, y: local.y, rotation })
    }
    if (parts.length === 0) continue
    const nodes = animatedNodes ? sampledProjectAt(project, timeMs).nodes : project.nodes
    measureRates(project, nodes, parts, pose, setupInverse, rates)
  }
  const still = new Set(
    [...samples]
      .filter(([, own]) => own.every((sample) => sample.x === own[0]!.x && sample.y === own[0]!.y))
      .map(([id]) => id),
  )
  const tolerances = bakeTolerances(baked, parts, rates, still)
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
