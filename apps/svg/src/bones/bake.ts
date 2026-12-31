// SPDX-License-Identifier: Apache-2.0
// What the exporters need from the bones, as data (docs/spec/svg-bones.md, Save and export).
import { sampleTrack } from '../engine/sample'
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
import type { AnimTrack, Keyframe, NodeId, Project, Vec2 } from '../model/types'
import {
  boneWorldMatrices,
  chainMatrices,
  IDENTITY,
  ikBoneIds,
  ikChainBoneIds,
  isBoneProperty,
  isIdentityMatrix,
  placedPose,
  poseAt,
  setupPose,
  stretchedMatrices,
} from './pose'
import type { BoneProperty } from './pose'
import type { BoneId, BonePlace, BoneProject, Pose } from './types'

/** A bone's place at one frame, as its stretched parent puts it (`placedPose`). */
export interface BoneSample extends BonePlace {
  timeMs: number
}

export type BoneAnimation =
  | ({ kind: 'static' } & BonePlace)
  /** The bone's own tracks, easing kept; a property without a track keeps its `base` value. */
  | { kind: 'keyframes'; base: BonePlace; x?: Keyframe[]; y?: Keyframe[]; rotation?: Keyframe[] }
  /** One sample per frame, thinned; for `bakedBoneIds`. */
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

/**
 * The most frames an export samples one by one (IK baked, a group around attached parts
 * drawn per frame): an hour at 60 fps (svg-bones.md, Save and export).
 */
export const MAX_SAMPLED_FRAMES = 216_000

/** An export that would sample more than MAX_SAMPLED_FRAMES frames is refused. */
export class TooManyFramesError extends Error {
  /** what the editor says for it */
  readonly key = 'export.tooManyFrames'
  constructor(readonly frames: number) {
    super(
      `This animation has ${frames} frames to sample; an export samples at most ${MAX_SAMPLED_FRAMES} (an hour at 60 fps). Shorten it or lower its frame rate.`,
    )
    this.name = 'TooManyFramesError'
  }
}

/**
 * The index of the last frame sampled (0 without fps or duration); its time is the end.
 * Throws TooManyFramesError past MAX_SAMPLED_FRAMES.
 */
export function lastFrame(fps: number, durationMs: number): number {
  if (!(fps > 0) || !(durationMs > 0)) return 0
  const last = Math.ceil((durationMs * fps) / 1000 - 1e-9)
  if (last + 1 > MAX_SAMPLED_FRAMES) throw new TooManyFramesError(last + 1)
  return last
}

/**
 * Frame `frame`'s time: `frame · 1000 / fps`, by multiplication, never by adding a step (frame
 * 60 of 60 fps is 1000 ms exactly); the last frame (`last`) is the duration exactly.
 */
export function frameTime(frame: number, last: number, fps: number, durationMs: number): number {
  if (frame <= 0) return 0
  return frame >= last ? durationMs : Math.min((frame * 1000) / fps, durationMs)
}

/** The time of every frame (frameTime), the last one at the end. */
export function frameTimes(fps: number, durationMs: number): number[] {
  const last = lastFrame(fps, durationMs)
  const times: number[] = []
  for (let frame = 0; frame <= last; frame += 1) times.push(frameTime(frame, last, fps, durationMs))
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
    const at = (key: keyof BonePlace) => left[key] + (right[key] - left[key]) * progress
    if (Math.abs(at('rotation') - sample.rotation) > tolerance.rotation) return false
    if (Math.abs(at('x') - sample.x) > tolerance.position) return false
    if (Math.abs(at('y') - sample.y) > tolerance.position) return false
  }
  return true
}

const THINNED = ['rotation', 'x', 'y'] as const

/**
 * The slopes from the anchor a line may take and still pass within tolerance of every sample
 * since it, per value: a line to a later sample reproduces them all when its slope is inside.
 * Kept as the run grows, so a long run is not checked again from its anchor at every sample
 * (quadratic on a long dense bake, Codex svg-blend2-r1 P2).
 */
type Corridor = Record<(typeof THINNED)[number], [number, number]>

const openCorridor = (): Corridor => ({
  rotation: [-Infinity, Infinity],
  x: [-Infinity, Infinity],
  y: [-Infinity, Infinity],
})

function narrow(
  corridor: Corridor,
  left: BoneSample,
  sample: BoneSample,
  tolerance: ThinTolerance,
) {
  const dt = sample.timeMs - left.timeMs
  for (const key of THINNED) {
    const tol = key === 'rotation' ? tolerance.rotation : tolerance.position
    const range = corridor[key]
    const off = sample[key] - left[key]
    if (dt > 0) {
      range[0] = Math.max(range[0], (off - tol) / dt)
      range[1] = Math.min(range[1], (off + tol) / dt)
    } else if (Math.abs(off) > tol) range[0] = Infinity
  }
}

function fits(corridor: Corridor, left: BoneSample, right: BoneSample): boolean {
  const span = right.timeMs - left.timeMs
  return THINNED.every((key) => {
    const slope = (right[key] - left[key]) / span
    return corridor[key][0] <= slope && slope <= corridor[key][1]
  })
}

/** The indices of the samples kept when every one a line between kept ones gives is dropped. */
function thinIndices(samples: BoneSample[], tolerance: ThinTolerance): number[] {
  if (samples.length <= 2) return samples.map((_, index) => index)
  const kept = [0]
  let anchor = 0
  let corridor = openCorridor()
  for (let index = 2; index < samples.length; index += 1) {
    narrow(corridor, samples[anchor], samples[index - 1], tolerance)
    // a line of no length (two samples at one time) is checked sample by sample, as before
    const span = samples[index].timeMs - samples[anchor].timeMs
    if (
      span > 0
        ? fits(corridor, samples[anchor], samples[index])
        : reproduces(samples, anchor, index, tolerance)
    )
      continue
    anchor = index - 1
    kept.push(anchor)
    corridor = openCorridor()
  }
  kept.push(samples.length - 1)
  return kept
}

/** Drops every sample a linear interpolation between the kept ones reproduces within tolerance. */
export function thinSamples(samples: BoneSample[], tolerance: ThinTolerance): BoneSample[] {
  return thinIndices(samples, tolerance).map((index) => samples[index]!)
}

/**
 * How far an exported part may lie from where the editor draws it, at any frame, from the
 * thinning of baked bones (svg-bones.md, Save and export).
 */
export const PART_ERROR = 0.2

/**
 * The first, cheap thinning of each baked bone (degrees, units). It bounds nothing by itself:
 * the verification puts back every frame a part needs.
 */
const FIRST_THIN: ThinTolerance = { rotation: 0.05, position: 0.05 }

/** Verification passes before every frame of every baked bone is kept. */
const MAX_PASSES = 8

/** An attached node that baked bones move: its group chain (outermost first) and those bones. */
interface BakedPart {
  chain: NodeId[]
  bones: BoneId[]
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
    if (bones.size > 0) parts.push({ chain, bones: [...bones] })
  }
  return parts
}

/** The corners of a node's painted box, as drawn now (its animated shape, stroke and children). */
function boxCorners(project: Project, id: NodeId): Vec2[] {
  const box = getNodeOwnBBox(project, id, { painted: true })
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ]
}

/** A part's box corners as drawn with these bone matrices (as `displayProjectAt` draws them). */
function drawnCorners(
  nodes: BoneProject['nodes'],
  part: BakedPart,
  corners: Vec2[],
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
  return corners.map((corner) => applyMatrix(drawn, corner))
}

/** Whether a node or any node inside it has an animated property. */
function subtreeAnimated(project: BoneProject, id: NodeId, animated: Set<NodeId>): boolean {
  const seen = new Set<NodeId>()
  const stack = [id]
  while (stack.length > 0) {
    const current = stack.pop()!
    if (seen.has(current)) continue
    seen.add(current)
    if (animated.has(current)) return true
    const node = project.nodes[current]
    // one push per child: a spread of a wide group overflows the call stack
    // one push per child: a spread of a wide group overflows the call stack
    if (node?.type === 'group') for (const child of node.children) stack.push(child)
  }
  return false
}

/** The baked bones' kept sample indices, sorted, and which frames they keep. */
interface Kept {
  indices: number[]
  at: Uint8Array
}

/** A baked bone's value at frame `index` as the exporters play its kept samples (linearly). */
function played(samples: BoneSample[], kept: Kept, index: number): BonePlace {
  if (kept.at[index]) return samples[index]!
  let [low, high] = [0, kept.indices.length - 1]
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (kept.indices[middle]! < index) low = middle
    else high = middle
  }
  const [left, right] = [samples[kept.indices[low]!]!, samples[kept.indices[high]!]!]
  const progress = (samples[index]!.timeMs - left.timeMs) / (right.timeMs - left.timeMs)
  const at = (key: keyof BonePlace) => left[key] + (right[key] - left[key]) * progress
  return { x: at('x'), y: at('y'), rotation: at('rotation') }
}

/** The bones the parts' drawing depends on (their chains), as a project of those bones alone. */
function partRig(project: BoneProject, parts: BakedPart[]): BoneProject {
  const used = new Set<BoneId>()
  for (const part of parts)
    for (const id of part.chain) {
      const boneId = project.nodes[id]!.boneId
      if (boneId) for (const bone of boneChain(project, boneId)) used.add(bone)
    }
  const bones = Object.fromEntries([...used].map((id) => [id, project.bones![id]!]))
  return { ...project, bones, boneOrder: (project.boneOrder ?? []).filter((id) => used.has(id)) }
}

/**
 * Puts back kept samples until every part drawn from the kept samples (as the exporters
 * interpolate them) lies within `PART_ERROR` of the sampler's drawing at every frame, its box
 * as drawn at that frame (svg-bones.md, Save and export). Sound by construction: every frame
 * is compared; after `MAX_PASSES` every frame of every baked bone is kept.
 */
function verify(
  project: BoneProject,
  times: number[],
  full: Map<BoneId, BoneSample[]>,
  kept: Map<BoneId, Kept>,
  parts: BakedPart[],
): void {
  const rig = partRig(project, parts)
  const setupInverse = new Map(
    [...boneWorldMatrices(rig, setupPose(rig))].map(([id, world]) => [
      id,
      invertMatrix(world) ?? IDENTITY,
    ]),
  )
  const driven = ikBoneIds(project)
  // the parts' bones' own tracks (an IK chain's rotation tracks are ignored, as poseAt does)
  const tracks = project.tracks.filter(
    (track): track is AnimTrack & { boneId: BoneId; property: BoneProperty } =>
      track.boneId !== undefined &&
      rig.bones![track.boneId] !== undefined &&
      isBoneProperty(track.property) &&
      track.keyframes.length > 0 &&
      !(track.property === 'rotation' && driven.has(track.boneId)),
  )
  const stretches = tracks.some((track) => track.property === 'scaleX')
  // A part's box is measured once unless its own drawing (it or a node inside it) is
  // animated; its chain is read from the sampled document only when a node on it is.
  const animated = new Set(
    project.tracks
      .filter((track) => track.boneId === undefined && track.keyframes.length > 0)
      .map((track) => track.nodeId),
  )
  const still = parts.map((part) =>
    subtreeAnimated(project, part.chain.at(-1)!, animated)
      ? null
      : boxCorners(project, part.chain.at(-1)!),
  )
  const sampled =
    still.includes(null) || parts.some((part) => part.chain.some((id) => animated.has(id)))
  const setup = setupPose(rig)
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const add = new Map<number, Set<BoneId>>()
    // every frame on every pass: a sample put back for one part changes the others on its bone
    for (const index of times.keys()) {
      const time = times[index]!
      const own: Pose = { ...setup }
      for (const track of tracks) {
        const value = sampleTrack(track, time)
        if (typeof value === 'number' && Number.isFinite(value))
          own[track.boneId] = { ...own[track.boneId]!, [track.property]: value }
      }
      const exact = stretches ? { ...placedPose(rig, own) } : own
      const thinned: Pose = { ...exact }
      let dropped = false
      for (const [id, samples] of full) {
        if (!exact[id]) continue
        exact[id] = { ...exact[id], ...samples[index]! }
        thinned[id] = { ...exact[id], ...played(samples, kept.get(id)!, index) }
        dropped ||= !kept.get(id)!.at[index]
      }
      if (!dropped) continue
      const nodes = sampled ? sampledProjectAt(project, time) : project
      const [truth, shown] = [exact, thinned].map((pose) =>
        stretchedMatrices(chainMatrices(rig, pose), pose),
      ) as [Map<BoneId, Matrix>, Map<BoneId, Matrix>]
      parts.forEach((part, k) => {
        if (part.bones.every((id) => kept.get(id)!.at[index])) return
        const corners = still[k] ?? boxCorners(nodes, part.chain.at(-1)!)
        const a = drawnCorners(nodes.nodes, part, corners, truth, setupInverse)
        const b = drawnCorners(nodes.nodes, part, corners, shown, setupInverse)
        if (a.some((p, c) => Math.hypot(p.x - b[c]!.x, p.y - b[c]!.y) > PART_ERROR)) {
          const bones = add.get(index) ?? new Set<BoneId>()
          for (const id of part.bones) if (!kept.get(id)!.at[index]) bones.add(id)
          add.set(index, bones)
        }
      })
    }
    if (add.size === 0) return
    for (const [index, bones] of add)
      for (const id of bones) {
        const own = kept.get(id)!
        own.at[index] = 1
        own.indices.splice(
          own.indices.findIndex((at) => at > index),
          0,
          index,
        )
      }
  }
  // still not clean: keep every frame (exact at every frame)
  for (const own of kept.values()) {
    own.indices = [...times.keys()]
    own.at.fill(1)
  }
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
  const baked = bakedBoneIds(project)
  const times = frameTimes(fps, durationMs)
  // one frame at a time: only the baked bones' samples are kept
  const full = new Map<BoneId, BoneSample[]>([...baked].map((id) => [id, []]))
  for (const timeMs of times) {
    const pose = placedPose(project, poseAt(project, timeMs))
    for (const [id, own] of full) {
      const local = pose[id]
      if (!local) continue
      const previous = own.at(-1)?.rotation ?? local.rotation
      // Whole turns are removed between frames, so the interpolation never spins the long way.
      const rotation = local.rotation + 360 * Math.round((previous - local.rotation) / 360)
      own.push({ timeMs, x: local.x, y: local.y, rotation })
    }
  }
  const kept = new Map<BoneId, Kept>()
  for (const [id, own] of full) {
    const indices = thinIndices(own, FIRST_THIN)
    const at = new Uint8Array(own.length)
    for (const index of indices) at[index] = 1
    kept.set(id, { indices, at })
  }
  const parts = bakedParts(project, baked)
  if (parts.length > 0 && times.length > 2) verify(project, times, full, kept, parts)
  const samples = new Map(
    [...full].map(([id, own]) => [id, kept.get(id)!.indices.map((index) => own[index]!)]),
  )
  bakeCache.set(project, { key, samples })
  return samples.get(boneId) ?? []
}

/** The keys of a bone's own stretch, which its parts and its children's places take on. */
export function boneStretch(project: BoneProject, boneId: BoneId): Keyframe[] | null {
  const track = project.tracks.find(
    (item) => item.boneId === boneId && item.property === 'scaleX' && item.keyframes.length > 0,
  )
  return track?.keyframes ?? null
}

/**
 * The bones an export bakes per frame: those of an IK chain, and one with a keyed place on a
 * parent with a keyed stretch (two easings at once).
 */
function bakedBoneIds(project: BoneProject): Set<BoneId> {
  const baked = ikChainBoneIds(project)
  for (const { boneId, property, keyframes } of project.tracks) {
    const parentId = boneId === undefined ? null : project.bones?.[boneId]?.parentId
    const places = (property === 'x' || property === 'y') && keyframes.length > 0
    if (places && parentId && boneStretch(project, parentId)) baked.add(boneId!)
  }
  return baked
}

/** How a bone moves over the animation: static, its own keyframes, or baked per frame. */
export function boneAnimation(
  project: BoneProject,
  boneId: BoneId,
  options: { fps: number; durationMs: number },
): BoneAnimation {
  const bone = project.bones?.[boneId]
  if (!bone) return { kind: 'static', x: 0, y: 0, rotation: 0 }
  if (bakedBoneIds(project).has(boneId)) {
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
  const stretch = bone.x !== 0 && bone.parentId ? boneStretch(project, bone.parentId) : null
  if (stretch) {
    animation.x = stretch.map((key) => ({ ...key, value: Number(key.value) * bone.x }))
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
