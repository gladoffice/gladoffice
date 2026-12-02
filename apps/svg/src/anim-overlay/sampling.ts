// SPDX-License-Identifier: Apache-2.0
// The documents and points the onion skin and the motion paths draw, from the editor's own
// sampler (docs/spec/svg-bones.md, Onion skin and motion paths). Pure: no DOM, no Svelte.
// Each cache holds the latest document version only (the project object, which every edit
// replaces): the undo history keeps old versions, never their samples.
import { boneWorldMatrices, cachedPoseAt, poseCache, validIk } from '../bones/pose'
import { displayProjectAt } from '../engine/apply'
import { applyMatrix, getNodeOwnBBox, getNodeWorldMatrix, parentIndex } from '../model/geometry'
import type { AnimatableProperty, BoneId, NodeId, Project, Vec2 } from '../model/types'
import { versionCache } from '../model/version-cache'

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
 * Every frame's time from 0 to `duration` (ms), at most `max` of them (a coarser whole-frame
 * stride beyond), both ends included.
 */
export function pathSampleTimes(duration: number, fps: number, max = MAX_PATH_SAMPLES): number[] {
  if (!(duration > 0)) return [0]
  const frameMs = 1000 / Math.max(1, fps)
  const frames = Math.max(1, Math.round(duration / frameMs))
  // ceil(frames / stride) times before the end, at most max - 1
  const stride = Math.max(1, Math.ceil(frames / Math.max(1, max - 1)))
  const times: number[] = []
  for (let frame = 0; frame < frames; frame += stride) times.push(frame * frameMs)
  times.push(duration)
  return times
}

export interface MotionPath {
  /** `bone:<id>` or `node:<id>` */
  key: string
  points: Vec2[]
  /** where it is at each keyframe time of the tracks that move it */
  keys: Vec2[]
}

/** The bone and its ancestors, and for a bone of an IK chain the target and its ancestors. */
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
      if ((constraint.boneIds as BoneId[]).includes(id)) pending.push(constraint.targetId)
  }
  return result
}

/** The node and its groups. */
function nodeChain(id: NodeId, parents: ReadonlyMap<NodeId, NodeId>): NodeId[] {
  const chain: NodeId[] = []
  for (let at: NodeId | undefined = id; at && !chain.includes(at); at = parents.get(at))
    chain.push(at)
  return chain
}

/** the properties that move a layer or a bone; paint, opacity and dashes do not */
const MOTION: ReadonlySet<AnimatableProperty> = new Set([
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'pathD',
])

/** The times of the keys that move these nodes and bones, at any time, sorted. */
function keyTimes(project: Project, nodes: Set<NodeId>, bones: Set<BoneId>): number[] {
  const times = new Set<number>()
  for (const track of project.tracks) {
    if (!MOTION.has(track.property)) continue
    const moves = track.boneId !== undefined ? bones.has(track.boneId) : nodes.has(track.nodeId)
    if (moves) for (const key of track.keyframes) times.add(key.time)
  }
  return [...times].sort((a, b) => a - b)
}

function boneTip(project: Project, id: BoneId, time: number): Vec2 | null {
  const matrix = boneWorldMatrices(project, cachedPoseAt(project, time)).get(id)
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

/**
 * The path of one target: a point at every sample time and at every key time of the tracks
 * that move it (so a key between coarse samples is on the line), and a dot at each key within
 * the animation; null when nothing keys it or it never moves.
 */
function pathOf(
  key: string,
  project: Project,
  samples: number[],
  keys: number[],
  point: (time: number) => Vec2 | null,
): MotionPath | null {
  if (keys.length === 0) return null
  const inside = keys.filter((time) => time >= 0 && time <= project.duration)
  // a frame's time a hair from a key's (500 ms against 15 × 33.33…) is the key's
  const nearKey = (time: number) => inside.some((key) => Math.abs(key - time) < 0.01)
  const times = [...inside, ...samples.filter((time) => !nearKey(time))].sort((a, b) => a - b)
  const at = new Map(times.map((time) => [time, point(time)]))
  const points = times.map((time) => at.get(time)).filter((value): value is Vec2 => !!value)
  if (points.length < 2 || !moves(points)) return null
  const dots = inside.map((time) => at.get(time)).filter((value): value is Vec2 => !!value)
  return { key, points, keys: dots }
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
  return pathCache.get(project, JSON.stringify([selection.boneId, selection.nodeIds]), () => {
    const samples = pathSampleTimes(project.duration, project.fps)
    const result: MotionPath[] = []
    const { boneId } = selection
    if (boneId && project.bones?.[boneId]) {
      const keys = keyTimes(project, new Set(), bonesMoving(project, [boneId]))
      const path = pathOf(`bone:${boneId}`, project, samples, keys, (time) =>
        boneTip(project, boneId, time),
      )
      if (path) result.push(path)
    }
    // the groups are the same at every time: one index serves every sample
    const parents = parentIndex(project)
    for (const id of selection.nodeIds) {
      if (!project.nodes[id]) continue
      const chain = nodeChain(id, parents)
      const attached = chain
        .map((nodeId) => project.nodes[nodeId]?.boneId)
        .filter((bone): bone is BoneId => bone !== undefined)
      const keys = keyTimes(project, new Set(chain), bonesMoving(project, attached))
      // one sampled document per time, shared with the ghosts, serves every selected layer
      const path = pathOf(`node:${id}`, project, samples, keys, (time) =>
        nodePoint(ghostProjectAt(project, time), id, parents),
      )
      if (path) result.push(path)
    }
    return result
  })
}
