// SPDX-License-Identifier: Apache-2.0
// Bone poses, IK and the matrices of attached parts (docs/spec/svg-bones.md, Model).
// The canvas, every exporter and the tests use these numbers.
import {
  findParentId,
  getNodeParentWorldMatrix,
  invertMatrix,
  matrixForTransform,
  multiplyMatrices,
  parentIndex,
} from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Bone, NodeId, PathNode, SceneNode } from '../model/types'
import { versionCache } from '../model/version-cache'
import { sampleTrack } from '../engine/sample'
import { mixRotation, solveOneBone, solveTwoBone } from './ik'
import type {
  BoneId,
  BoneLocal,
  BoneProject,
  BoneTrack,
  IkConstraint,
  Pose,
  PosePatch,
} from './types'

export const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

/** The properties a bone track animates, beside an IK chain's (`IK_PROPERTIES`). */
export const BONE_PROPERTIES = ['x', 'y', 'rotation', 'scaleX'] as const
export type BoneProperty = (typeof BONE_PROPERTIES)[number]
export const isBoneProperty = (property: string): property is BoneProperty =>
  (BONE_PROPERTIES as readonly string[]).includes(property)

/** A bone never shrinks to nothing or turns inside out: its matrix stays invertible. */
export const MIN_STRETCH = 0.01
export const stretchOf = (local: BoneLocal | undefined): number =>
  Math.max(MIN_STRETCH, local?.scaleX ?? 1)

/** `translate(x, y) · rotate(rotation)`. */
export function boneLocalMatrix(local: BoneLocal): Matrix {
  const radians = (local.rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { a: cos, b: sin, c: -sin, d: cos, e: local.x, f: local.y }
}

export function isIdentityMatrix(matrix: Matrix, tolerance = 1e-9): boolean {
  return (
    Math.abs(matrix.a - 1) <= tolerance &&
    Math.abs(matrix.b) <= tolerance &&
    Math.abs(matrix.c) <= tolerance &&
    Math.abs(matrix.d - 1) <= tolerance &&
    Math.abs(matrix.e) <= tolerance &&
    Math.abs(matrix.f) <= tolerance
  )
}

/** Every bone id once: `boneOrder` first, then any bone it misses. */
export function orderedBoneIds(project: BoneProject): BoneId[] {
  const bones = project.bones ?? {}
  const ids = (project.boneOrder ?? []).filter((id) => bones[id])
  const seen = new Set(ids)
  for (const id of Object.keys(bones)) if (!seen.has(id)) ids.push(id)
  return [...new Set(ids)]
}

/** True when `ancestorId` is on the parent chain of `id`. */
export function isBoneDescendant(project: BoneProject, id: BoneId, ancestorId: BoneId): boolean {
  const bones = project.bones ?? {}
  const seen = new Set<BoneId>()
  let current = bones[id]?.parentId ?? null
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true
    seen.add(current)
    current = bones[current]?.parentId ?? null
  }
  return false
}

/**
 * The constraints that can be solved: bones and target exist, the chain is linked, and the
 * target is neither in the chain nor carried by it.
 */
export function validIk(project: BoneProject): IkConstraint[] {
  const bones = project.bones ?? {}
  return (project.ik ?? []).filter((constraint) => {
    if (!bones[constraint.targetId] || !constraint.boneIds.every((id) => bones[id])) return false
    if (
      constraint.boneIds.some(
        (id) => id === constraint.targetId || isBoneDescendant(project, constraint.targetId, id),
      )
    )
      return false
    return (
      constraint.boneIds.length === 1 ||
      bones[constraint.boneIds[1]].parentId === constraint.boneIds[0]
    )
  })
}

/** The track properties that key a constraint, on its chain's last bone (svg-bones.md, Model). */
export const IK_PROPERTIES: ReadonlySet<string> = new Set(['ikMix', 'ikBend'])

export function ikKeyBoneId(constraint: IkConstraint): BoneId {
  return constraint.boneIds[constraint.boneIds.length - 1]!
}

// one scan of the tracks per document version: poseAt runs once per frame (review 2026-12-08)
const ikTracks = new WeakMap<BoneProject, Map<string, BoneTrack>>()

/** The keyed `ikMix` or `ikBend` track of a constraint, its keys sorted by time. */
function ikTrack(project: BoneProject, constraint: IkConstraint, property: 'ikMix' | 'ikBend') {
  let index = ikTracks.get(project)
  if (!index) {
    index = new Map()
    for (const track of project.tracks)
      if (track.boneId !== undefined && IK_PROPERTIES.has(track.property) && track.keyframes.length)
        index.set(`${track.boneId}\0${track.property}`, {
          ...track,
          keyframes: [...track.keyframes].sort((a, b) => a.time - b.time),
        })
    ikTracks.set(project, index)
  }
  return index.get(`${ikKeyBoneId(constraint)}\0${property}`)
}

export interface IkSettings {
  mix: number
  softness: number
  bend: 1 | -1
}

/**
 * A constraint's mix, softness and bend at `timeMs` (`null`: its own values, Design mode).
 * Keyed values win; the bend holds the last key at or before the time, else the first key.
 */
export function ikSettingsAt(
  project: BoneProject,
  constraint: IkConstraint,
  timeMs: number | null,
): IkSettings {
  let mix = constraint.mix ?? 1
  let bend = constraint.bend
  if (timeMs !== null) {
    const mixKeys = ikTrack(project, constraint, 'ikMix')
    const keyedMix = mixKeys && sampleTrack(mixKeys, timeMs)
    if (typeof keyedMix === 'number' && Number.isFinite(keyedMix)) mix = keyedMix
    const bendKeys = ikTrack(project, constraint, 'ikBend')?.keyframes ?? []
    let held = bendKeys[0]
    for (const key of bendKeys) {
      if (key.time > timeMs) break
      held = key
    }
    if (typeof held?.value === 'number' && held.value !== 0) bend = held.value < 0 ? -1 : 1
  }
  return {
    mix: Math.min(1, Math.max(0, mix)),
    softness: constraint.boneIds.length === 2 ? Math.max(0, constraint.softness ?? 0) : 0,
    bend,
  }
}

/** The bones whose rotation IK drives alone (mix 1, not keyed): their rotation tracks are ignored. */
export function ikBoneIds(project: BoneProject): Set<BoneId> {
  return new Set(
    validIk(project)
      .filter((constraint) => (constraint.mix ?? 1) >= 1 && !ikTrack(project, constraint, 'ikMix'))
      .flatMap((constraint) => constraint.boneIds),
  )
}

/** Every bone of a solvable chain, at any mix: the exports bake their rotations. */
export function ikChainBoneIds(project: BoneProject): Set<BoneId> {
  return new Set(validIk(project).flatMap((constraint) => constraint.boneIds))
}

/** The bones' own values: the setup pose. */
export function setupPose(project: BoneProject): Pose {
  const pose: Pose = {}
  for (const [id, item] of Object.entries(project.bones ?? {})) {
    pose[id] = { x: item.x, y: item.y, rotation: item.rotation }
  }
  return pose
}

/**
 * The pose with each bone's `x` as its stretched parent places it: a child keeps its place on
 * the stretched bone and takes no stretch itself. The same pose when nothing is stretched.
 */
export function placedPose(project: BoneProject, pose: Pose): Pose {
  let placed = pose
  const bones = project.bones ?? {}
  for (const id in bones) {
    const local = pose[id]
    const parentId = bones[id]!.parentId
    const stretch = parentId ? stretchOf(pose[parentId]) : 1
    if (!local || stretch === 1) continue
    if (placed === pose) placed = { ...pose }
    placed[id] = { ...local, x: local.x * stretch }
  }
  return placed
}

/**
 * World matrices of every bone, parents first, without their own stretch
 * (`stretchedMatrices`). A bone with a missing parent, or one closing a cycle, is a root.
 */
export function boneWorldMatrices(project: BoneProject, pose: Pose): Map<BoneId, Matrix> {
  return chainMatrices(project, placedPose(project, pose))
}

/** The bones' matrices with each one's own stretch: what its parts and its tip are drawn with. */
export function stretchedMatrices(worlds: Map<BoneId, Matrix>, pose: Pose): Map<BoneId, Matrix> {
  let result = worlds
  for (const [id, matrix] of worlds) {
    const stretch = stretchOf(pose[id])
    if (stretch === 1) continue
    if (result === worlds) result = new Map(worlds)
    result.set(id, { ...matrix, a: matrix.a * stretch, b: matrix.b * stretch })
  }
  return result
}

/** `boneWorldMatrices` of a pose whose places are worked out already (`placedPose`). */
export function chainMatrices(project: BoneProject, pose: Pose): Map<BoneId, Matrix> {
  const bones = project.bones ?? {}
  const result = new Map<BoneId, Matrix>()
  const visiting = new Set<BoneId>()

  const visit = (id: BoneId): Matrix => {
    const known = result.get(id)
    if (known) return known
    const item = bones[id]
    visiting.add(id)
    const parentId = item.parentId
    const parent =
      parentId && bones[parentId] && !visiting.has(parentId) ? visit(parentId) : IDENTITY
    visiting.delete(id)
    const matrix = multiplyMatrices(parent, boneLocalMatrix(pose[id] ?? item))
    result.set(id, matrix)
    return matrix
  }

  for (const id of orderedBoneIds(project)) visit(id)
  return result
}

function solveIk(project: BoneProject, pose: Pose, timeMs: number | null): Pose {
  const bones = project.bones ?? {}
  let solved = pose
  for (const constraint of validIk(project)) {
    const { mix, softness, bend } = ikSettingsAt(project, constraint, timeMs)
    if (mix <= 0) continue
    const world = boneWorldMatrices(project, solved)
    const frames = stretchedMatrices(world, solved)
    const targetWorld = world.get(constraint.targetId)!
    const target = { x: targetWorld.e, y: targetWorld.f }
    const [firstId, secondId] = constraint.boneIds
    const parentId = bones[firstId].parentId
    const parentWorld = (parentId && frames.get(parentId)) || IDENTITY
    const first = solved[firstId]
    if (secondId === undefined) {
      solved = {
        ...solved,
        [firstId]: {
          ...first,
          rotation: mixRotation(first.rotation, solveOneBone(parentWorld, first, target), mix),
        },
      }
      continue
    }
    const second = solved[secondId]
    const rotations = solveTwoBone(
      parentWorld,
      first,
      { ...second, x: second.x * stretchOf(first) },
      bones[secondId].length * stretchOf(second),
      target,
      bend,
      softness,
    )
    solved = {
      ...solved,
      [firstId]: { ...first, rotation: mixRotation(first.rotation, rotations.a, mix) },
      [secondId]: { ...second, rotation: mixRotation(second.rotation, rotations.b, mix) },
    }
  }
  return solved
}

/**
 * The pose at `timeMs`: bone tracks sampled over the setup pose, then `patch` (a preview),
 * then the IK constraints in order. `null` samples no bone track: the setup pose with IK
 * solved from the targets' setup places (Design mode, svg-bones.md, Editing).
 */
export function poseAt(project: BoneProject, timeMs: number | null, patch?: PosePatch): Pose {
  return solveIk(project, fkPoseAt(project, timeMs, patch), timeMs)
}

/** `poseAt` before the IK constraints: the FK pose a constraint's mix blends with. */
export function fkPoseAt(project: BoneProject, timeMs: number | null, patch?: PosePatch): Pose {
  const bones = project.bones ?? {}
  const driven = ikBoneIds(project)
  const pose = setupPose(project)
  if (timeMs !== null) {
    for (const track of project.tracks) {
      const id = track.boneId
      if (!id || !bones[id] || !isBoneProperty(track.property) || track.keyframes.length === 0)
        continue
      if (track.property === 'rotation' && driven.has(id)) continue
      const value = sampleTrack(track, timeMs)
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      pose[id] = { ...pose[id], [track.property]: value }
    }
  }
  for (const [id, values] of Object.entries(patch ?? {})) {
    if (pose[id]) pose[id] = { ...pose[id], ...values }
  }
  return pose
}

/** sampled poses of the latest document version (the project object; an edit makes a new one) */
export const poseCache = versionCache<number, Pose>(640)

/**
 * `poseAt(project, timeMs)` cached for the latest document version and time, for the views
 * that sample many frames again and again (svg-bones.md, Onion skin and motion paths):
 * scrubbing never solves the IK of a frame twice. The pose is shared: callers never change it.
 */
export function cachedPoseAt(project: BoneProject, timeMs: number): Pose {
  return poseCache.get(project, timeMs, () => poseAt(project, timeMs))
}

/**
 * The bones a path bends over, its own first; null for a layer that is rigid or on no bone.
 */
export function bendBones(project: BoneProject, node: SceneNode): BoneId[] | null {
  if (node.type !== 'path' || !node.bendBoneIds?.length || !node.boneId) return null
  const ids = [...new Set([node.boneId, ...node.bendBoneIds])].filter((id) => project.bones?.[id])
  return ids.length > 1 ? ids : null
}

/** A path on those of its bones that exist: the first is its own, any more bend it. */
export function withKnownBones(node: PathNode, bones: Record<BoneId, Bone>): PathNode {
  const { boneId, bendBoneIds = [], ...rest } = node
  const [own, ...more] = [...new Set([boneId, ...bendBoneIds])].filter((id) => id && bones[id])
  return {
    ...rest,
    ...(own ? { boneId: own } : {}),
    ...(more.length ? { bendBoneIds: more as BoneId[] } : {}),
  }
}

/** `partMatrix` from bone matrices already worked out (`now`, stretched, and the setup ones). */
export function partMatrixWith(
  project: BoneProject,
  nodeId: NodeId,
  now: Map<BoneId, Matrix>,
  setup: Map<BoneId, Matrix>,
  /** the document's groups (`parentIndex`), when many parts are looked up */
  parents?: () => ReadonlyMap<NodeId, NodeId>,
): Matrix {
  const node = project.nodes[nodeId]
  // a bending path's points move, not its matrix (bones/skin.ts)
  const boneId = node && !bendBones(project, node) ? node.boneId : undefined
  const current = boneId ? now.get(boneId) : undefined
  const inverse = boneId ? invertMatrix(setup.get(boneId) ?? IDENTITY) : null
  if (!current || !inverse) return IDENTITY
  const delta = multiplyMatrices(current, inverse)
  if (isIdentityMatrix(delta)) return IDENTITY
  const parent = getNodeParentWorldMatrix(project, nodeId, parents?.())
  if (isIdentityMatrix(parent, 0)) return delta
  const parentInverse = invertMatrix(parent)
  if (!parentInverse) return IDENTITY
  return multiplyMatrices(multiplyMatrices(parentInverse, delta), parent)
}

/**
 * The extra matrix in front of an attached node's own matrix: `P⁻¹ · D · P` with
 * `D = W(pose) · S(pose) · W(setup)⁻¹` (`S`: the bone's stretch) and `P` the node's parent group chain. Identity when the node
 * is not attached or the bone is in its setup place.
 */
export function partMatrix(project: BoneProject, nodeId: NodeId, pose: Pose): Matrix {
  return partMatrixWith(
    project,
    nodeId,
    stretchedMatrices(boneWorldMatrices(project, pose), pose),
    boneWorldMatrices(project, setupPose(project)),
  )
}

/**
 * `partMatrix` at `timeMs` (`null`: the setup pose, as `poseAt`) for every attached node;
 * identities are left out. `P` comes from `project`'s nodes, so pass the sampled project
 * when groups are animated.
 */
export function partMatrices(
  project: BoneProject,
  timeMs: number | null,
  patch?: PosePatch,
  /** the pose at `timeMs` when the caller has it already (`cachedPoseAt`) */
  pose?: Pose,
): Map<NodeId, Matrix> {
  const result = new Map<NodeId, Matrix>()
  if (!project.bones) return result
  const attached = Object.values(project.nodes).filter((node) => node.boneId)
  if (attached.length === 0) return result
  const shown = pose ?? poseAt(project, timeMs, patch)
  const now = stretchedMatrices(boneWorldMatrices(project, shown), shown)
  const setup = boneWorldMatrices(project, setupPose(project))
  // one index of the groups for every moved part, built on the first one
  let index: Map<NodeId, NodeId> | undefined
  const parents = () => (index ??= parentIndex(project))
  for (const node of attached) {
    const matrix = partMatrixWith(project, node.id, now, setup, parents)
    if (!isIdentityMatrix(matrix)) result.set(node.id, matrix)
  }
  return result
}

/** `id` and its groups, outermost first. */
export function nodeChain(project: BoneProject, id: NodeId): NodeId[] {
  const chain = [id]
  let parentId = findParentId(project, id)
  while (parentId && !chain.includes(parentId)) {
    chain.unshift(parentId)
    parentId = findParentId(project, parentId)
  }
  return chain
}

/** Every bone's matrix in a pose (`now`, stretched) and in the setup pose. */
export type BoneWorlds = { now: Map<BoneId, Matrix>; setup: Map<BoneId, Matrix> }

/**
 * A node's world matrix as drawn (without its own tracks): each node of its chain with its
 * bone matrix in front, as `displayProjectAt` folds them in.
 */
export function drawnMatrix(project: BoneProject, id: NodeId, worlds: BoneWorlds): Matrix {
  return nodeChain(project, id).reduce(
    (matrix, nodeId) =>
      multiplyMatrices(
        multiplyMatrices(matrix, partMatrixWith(project, nodeId, worlds.now, worlds.setup)),
        matrixForTransform(project.nodes[nodeId]!.transform),
      ),
    IDENTITY,
  )
}

/** The IK target that moves when `boneId` (a bone of that constraint's chain) is dragged. */
export function ikTargetOf(project: BoneProject, boneId: BoneId): BoneId | null {
  return (
    validIk(project).find((constraint) => constraint.boneIds.includes(boneId))?.targetId ?? null
  )
}
