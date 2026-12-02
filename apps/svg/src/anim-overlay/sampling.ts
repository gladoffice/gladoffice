// SPDX-License-Identifier: Apache-2.0
// The documents and points the onion skin and the motion paths draw, from the editor's own
// sampler (docs/spec/svg-bones.md, Onion skin and motion paths). Pure: no DOM, no Svelte.
// Each cache is keyed by the project object, which is the document's version: an edit makes
// a new one, so a stale entry is never read and goes with the old version.
import { boneWorldMatrices, cachedPoseAt, validIk } from '../bones/pose'
import { displayProjectAt } from '../engine/apply'
import {
  applyMatrix,
  findParentId,
  getNodeLocalBBox,
  getNodeWorldBBox,
  getNodeWorldMatrix,
} from '../model/geometry'
import type { BoneId, NodeId, Project, Vec2 } from '../model/types'

/**
 * sampled documents kept per version, shared by the ghosts and the layers' motion paths (one
 * path samples up to `MAX_PATH_SAMPLES` of them); a longer animation turns them over
 */
const GHOSTS_PER_VERSION = 640
const ghostCache = new WeakMap<Project, Map<number, Project>>()

/**
 * The document as it looks at `time` (ms), the same as the canvas would show it there; its
 * bone pose comes from `cachedPoseAt`, so a frame's IK is solved once per version.
 */
export function ghostProjectAt(project: Project, time: number): Project {
  let byTime = ghostCache.get(project)
  if (!byTime) ghostCache.set(project, (byTime = new Map()))
  const cached = byTime.get(time)
  if (cached) return cached
  const ghost = displayProjectAt(project, time, undefined, {
    pose: project.bones ? cachedPoseAt(project, time) : undefined,
  })
  if (byTime.size >= GHOSTS_PER_VERSION) byTime.delete(byTime.keys().next().value!)
  byTime.set(time, ghost)
  return ghost
}

/** most points a motion path samples; a longer animation takes a coarser whole-frame stride */
export const MAX_PATH_SAMPLES = 600

/** Every frame's time from 0 to `duration` (ms), at most `max` of them, the end included. */
export function pathSampleTimes(duration: number, fps: number, max = MAX_PATH_SAMPLES): number[] {
  const frameMs = 1000 / Math.max(1, fps)
  const frames = Math.max(0, Math.round(duration / frameMs))
  if (frames === 0) return [0]
  const stride = Math.max(1, Math.ceil((frames + 1) / max))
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
function nodeChain(project: Project, id: NodeId): NodeId[] {
  const chain: NodeId[] = []
  for (let at: NodeId | null = id; at && !chain.includes(at); at = findParentId(project, at))
    chain.push(at)
  return chain
}

/** The times of every key of the tracks of these nodes and bones, sorted. */
function keyTimes(project: Project, nodes: Set<NodeId>, bones: Set<BoneId>): number[] {
  const times = new Set<number>()
  for (const track of project.tracks) {
    const moves = track.boneId !== undefined ? bones.has(track.boneId) : nodes.has(track.nodeId)
    if (moves) for (const key of track.keyframes) times.add(key.time)
  }
  return [...times].sort((a, b) => a - b)
}

function boneTip(project: Project, id: BoneId, time: number): Vec2 | null {
  const matrix = boneWorldMatrices(project, cachedPoseAt(project, time)).get(id)
  return matrix ? applyMatrix(matrix, { x: project.bones![id].length, y: 0 }) : null
}

/** The centre of the node's own box, carried by its transform, groups and bone. */
function nodePoint(display: Project, id: NodeId): Vec2 | null {
  const node = display.nodes[id]
  if (!node) return null
  const local = node.type === 'foreign' ? (node.bbox ?? null) : getNodeLocalBBox(node)
  if (local) {
    const centre = { x: local.x + local.width / 2, y: local.y + local.height / 2 }
    return applyMatrix(getNodeWorldMatrix(display, id), centre)
  }
  const box = getNodeWorldBBox(display, id)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

function moves(points: Vec2[]): boolean {
  const [first] = points
  return points.some((point) => Math.hypot(point.x - first.x, point.y - first.y) > 1e-3)
}

const pathCache = new WeakMap<Project, Map<string, MotionPath[]>>()

/**
 * The paths of the selected bone's tip and of each selected layer from 0 to the duration, one
 * point per frame (at most `MAX_PATH_SAMPLES`), with the points at their keyframe times. A
 * target that never moves has no path.
 */
export function motionPaths(
  project: Project,
  selection: { boneId: BoneId | null; nodeIds: readonly NodeId[] },
): MotionPath[] {
  const cacheKey = `${selection.boneId ?? ''}|${selection.nodeIds.join(',')}`
  let byKey = pathCache.get(project)
  if (!byKey) pathCache.set(project, (byKey = new Map()))
  const cached = byKey.get(cacheKey)
  if (cached) return cached

  const times = pathSampleTimes(project.duration, project.fps)
  const result: MotionPath[] = []
  const { boneId } = selection
  if (boneId && project.bones?.[boneId]) {
    const point = (time: number) => boneTip(project, boneId, time)
    const points = times.map(point).filter((value): value is Vec2 => value !== null)
    const keys = keyTimes(project, new Set(), bonesMoving(project, [boneId]))
      .map(point)
      .filter((value): value is Vec2 => value !== null)
    if (points.length > 1 && moves(points)) result.push({ key: `bone:${boneId}`, points, keys })
  }
  const nodeIds = selection.nodeIds.filter((id) => project.nodes[id])
  if (nodeIds.length > 0) {
    // one sampled document per time, shared with the ghosts, serves every selected layer
    const display = (time: number) => ghostProjectAt(project, time)
    for (const id of nodeIds) {
      const chain = nodeChain(project, id)
      const attached = chain
        .map((nodeId) => project.nodes[nodeId]?.boneId)
        .filter((bone): bone is BoneId => bone !== undefined)
      const point = (time: number) => nodePoint(display(time), id)
      const points = times.map(point).filter((value): value is Vec2 => value !== null)
      const keys = keyTimes(project, new Set(chain), bonesMoving(project, attached))
        .map(point)
        .filter((value): value is Vec2 => value !== null)
      if (points.length > 1 && moves(points)) result.push({ key: `node:${id}`, points, keys })
    }
  }
  byKey.set(cacheKey, result)
  return result
}
