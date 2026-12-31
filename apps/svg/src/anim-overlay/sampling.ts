// SPDX-License-Identifier: Apache-2.0
// The documents and points the onion skin and the motion paths draw, from the editor's own
// sampler (docs/spec/svg-bones.md, Onion skin and motion paths). Pure: no DOM, no Svelte.
// Each cache holds the latest document version only (the project object, which every edit
// replaces): the undo history keeps old versions, never their samples.
import {
  bendBones,
  boneWorldMatrices,
  cachedPoseAt,
  ikBoneIds,
  poseCache,
  stretchedMatrices,
  validIk,
} from '../bones/pose'
import { displayProjectAt } from '../engine/apply'
import { applyMatrix, getNodeOwnBBox, getNodeWorldMatrix, parentIndex } from '../model/geometry'
import type { AnimatableProperty, BoneId, NodeId, Project, Vec2 } from '../model/types'
import { versionCache } from '../model/version-cache'
import { lastWholeFrame } from './times'

/**
 * sampled documents of the latest version, shared by the ghosts and the layers' motion paths
 * (one path samples up to `MAX_PATH_SAMPLES` of them); a longer animation turns them over
 */
const ghostCache = versionCache<number, Project>(640)
/** the motion paths of the latest version, per selection */
const pathCache = versionCache<string, MotionPath[]>(32)

/** Forgets every sample, when the overlays are off. */
export function releaseOverlaySamples(): void {
  ghostCache.clear()
  pathCache.clear()
  poseCache.clear()
}

/** `project` is the latest version: the samples of older ones go, even if none is drawn now. */
export function advanceOverlaySamples(project: Project): void {
  ghostCache.advance(project)
  pathCache.advance(project)
  poseCache.advance(project)
}

/**
 * The document as it looks at `time` (ms), the same as the canvas would show it there; its
 * bone pose comes from `cachedPoseAt`, so a frame's IK is solved once per version.
 */
export function ghostProjectAt(project: Project, time: number): Project {
  return ghostCache.get(project, time, () =>
    displayProjectAt(project, time, undefined, {
      pose: project.bones ? cachedPoseAt(project, time) : undefined,
    }),
  )
}

/** most points a motion path samples; a longer animation takes a coarser whole-frame stride */
export const MAX_PATH_SAMPLES = 600

/**
 * Every whole frame's time from 0 to `duration` (ms; a last frame shorter than the others
 * counts) and the end, at most `max` of them (a coarser whole-frame stride beyond).
 */
export function pathSampleTimes(duration: number, fps: number, max = MAX_PATH_SAMPLES): number[] {
  if (!(duration > 0)) return [0]
  const frameMs = 1000 / Math.max(1, fps)
  const last = lastWholeFrame(duration, frameMs)
  // the frames at `stride`, and the end when it is not one of them
  const count = (stride: number) => {
    const frames = Math.floor(last / stride)
    return frames + 1 + (duration - frames * stride * frameMs > 1e-6 ? 1 : 0)
  }
  let stride = Math.max(1, Math.ceil(last / Math.max(1, max - 1)))
  while (count(stride) > max) stride += 1
  const times: number[] = []
  for (let frame = 0; frame <= last; frame += stride) times.push(frame * frameMs)
  // the end itself, exactly (it may be the last frame's time give or take float noise)
  if (duration - times.at(-1)! > 1e-6) times.push(duration)
  else times[times.length - 1] = duration
  return times
}

export interface MotionPath {
  /** `bone:<id>` or `node:<id>` */
  key: string
  points: Vec2[]
  /** where it is at each keyframe time of the tracks that move it */
  keys: Vec2[]
}

/**
 * The bones whose keys move these: each bone's ancestors and, for a bone of an IK chain, the
 * chain's other bones (their offsets move the solved angles) and its target with its ancestors.
 */
function bonesMoving(project: Project, start: BoneId[]): Set<BoneId> {
  const bones = project.bones ?? {}
  const ik = validIk(project)
  const result = new Set<BoneId>()
  const pending = [...start]
  while (pending.length > 0) {
    const id = pending.pop()!
    if (result.has(id) || !bones[id]) continue
    result.add(id)
    const parent = bones[id].parentId
    if (parent) pending.push(parent)
    for (const constraint of ik)
      if ((constraint.boneIds as BoneId[]).includes(id))
        pending.push(...constraint.boneIds, constraint.targetId)
  }
  return result
}

/** The node, its groups and, for a group, everything in it (its box spans its contents). */
function nodesMoving(project: Project, id: NodeId, parents: ReadonlyMap<NodeId, NodeId>) {
  const result = new Set<NodeId>()
  for (let at: NodeId | undefined = parents.get(id); at && !result.has(at); at = parents.get(at))
    result.add(at)
  const pending = [id]
  while (pending.length > 0) {
    const at = pending.pop()!
    const node = project.nodes[at]
    if (!node || result.has(at)) continue
    result.add(at)
    if (node.type === 'group') pending.push(...node.children)
  }
  return result
}

/** the properties that move a layer or a bone; paint, opacity and dashes do not */
const MOTION: ReadonlySet<AnimatableProperty> = new Set([
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'pathD',
  'ikMix',
  'ikBend',
])

/**
 * The times of the keys that move these nodes and bones, at any time, sorted; a rotation key
 * of a bone an IK chain drives is left out (the solver sets that rotation, bones/pose.ts).
 */
function keyTimes(project: Project, nodes: Set<NodeId>, bones: Set<BoneId>): number[] {
  const driven = ikBoneIds(project)
  const times = new Set<number>()
  for (const track of project.tracks) {
    if (!MOTION.has(track.property)) continue
    const bone = track.boneId
    if (bone !== undefined && track.property === 'rotation' && driven.has(bone)) continue
    const moves = bone !== undefined ? bones.has(bone) : nodes.has(track.nodeId)
    if (moves) for (const key of track.keyframes) times.add(key.time)
  }
  return [...times].sort((a, b) => a - b)
}

function boneTip(project: Project, id: BoneId, time: number): Vec2 | null {
  const pose = cachedPoseAt(project, time)
  const matrix = stretchedMatrices(boneWorldMatrices(project, pose), pose).get(id)
  return matrix ? applyMatrix(matrix, { x: project.bones![id].length, y: 0 }) : null
}

/** The centre of the node's own box (a group's spans its contents), carried by its transform, groups and bone. */
function nodePoint(display: Project, id: NodeId, parents: ReadonlyMap<NodeId, NodeId>) {
  if (!display.nodes[id]) return null
  const box = getNodeOwnBBox(display, id)
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  return applyMatrix(getNodeWorldMatrix(display, id, parents), centre)
}

function moves(points: Vec2[]): boolean {
  const [first] = points
  return points.some((point) => Math.hypot(point.x - first.x, point.y - first.y) > 1e-3)
}

/** One target's times: every sample and every key (a key between coarse samples is on the line). */
interface Target {
  key: string
  times: number[]
  /** the key times within the animation: the dots */
  dots: number[]
  at: Map<number, Vec2 | null>
}

/** The target of these keys, or null when nothing keys it. */
function targetOf(key: string, project: Project, samples: number[], keys: number[]) {
  if (keys.length === 0) return null
  const dots = keys.filter((time) => time >= 0 && time <= project.duration)
  // a frame's time a hair from a key's (500 ms against 15 × 33.33…) is the key's
  const nearKey = (time: number) => dots.some((dot) => Math.abs(dot - time) < 0.01)
  const times = [...dots, ...samples.filter((time) => !nearKey(time))].sort((a, b) => a - b)
  return { key, times, dots, at: new Map() } satisfies Target
}

/** The target's path, or null when it never moves. */
function pathOf({ key, times, dots, at }: Target): MotionPath | null {
  const points = times.map((time) => at.get(time)).filter((value): value is Vec2 => !!value)
  if (points.length < 2 || !moves(points)) return null
  return { key, points, keys: dots.map((time) => at.get(time)).filter((v): v is Vec2 => !!v) }
}

/**
 * The paths of the selected bone's tip and of each selected layer from 0 to the duration, one
 * point per frame (at most `MAX_PATH_SAMPLES`, plus the key times), with dots at the keys that
 * move them. A target that never moves has no path.
 */
export function motionPaths(
  project: Project,
  selection: { boneId: BoneId | null; nodeIds: readonly NodeId[] },
): MotionPath[] {
  advanceOverlaySamples(project)
  return pathCache.get(project, JSON.stringify([selection.boneId, selection.nodeIds]), () => {
    const samples = pathSampleTimes(project.duration, project.fps)
    const result: MotionPath[] = []
    const { boneId } = selection
    if (boneId && project.bones?.[boneId]) {
      const keys = keyTimes(project, new Set(), bonesMoving(project, [boneId]))
      const target = targetOf(`bone:${boneId}`, project, samples, keys)
      if (target) {
        for (const time of target.times) target.at.set(time, boneTip(project, boneId, time))
        const path = pathOf(target)
        if (path) result.push(path)
      }
    }
    // the groups are the same at every time: one index serves every sample
    const parents = parentIndex(project)
    const layers: { id: NodeId; target: Target }[] = []
    for (const id of selection.nodeIds) {
      if (!project.nodes[id]) continue
      const nodes = nodesMoving(project, id, parents)
      const attached = [...nodes]
        .map((nodeId) => project.nodes[nodeId])
        .flatMap((node) => (node && bendBones(project, node)) ?? node?.boneId ?? [])
      const keys = keyTimes(project, nodes, bonesMoving(project, attached))
      const target = targetOf(`node:${id}`, project, samples, keys)
      if (target) layers.push({ id, target })
    }
    // time by time, so each sampled document (shared with the ghosts) serves every layer
    // once, however many times they need
    const times = [...new Set(layers.flatMap(({ target }) => target.times))].sort((a, b) => a - b)
    const wanted = layers.map(({ target }) => new Set(target.times))
    for (const time of times) {
      const display = ghostProjectAt(project, time)
      layers.forEach(({ id, target }, index) => {
        if (wanted[index].has(time)) target.at.set(time, nodePoint(display, id, parents))
      })
    }
    for (const { target } of layers) {
      const path = pathOf(target)
      if (path) result.push(path)
    }
    return result
  })
}
