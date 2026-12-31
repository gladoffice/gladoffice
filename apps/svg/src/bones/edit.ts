// SPDX-License-Identifier: Apache-2.0
// Pure bone edits (docs/spec/svg-bones.md, Editing): project in, new project out.
// A refused or empty edit returns the same project object, so a command can skip it.
import {
  applyMatrix,
  compensateTransformForAnchor,
  decomposeMatrix,
  findParentId,
  getNodeParentWorldMatrix,
  invertMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import { sampledProjectAt } from '../engine/apply'
import { serializeEditablePath } from '../engine/path-edit'
import type { Matrix } from '../model/geometry'
import type { NodeId, Transform, Vec2 } from '../model/types'
import {
  bendBones,
  boneWorldMatrices,
  drawnMatrix,
  IDENTITY,
  IK_PROPERTIES,
  ikKeyBoneId,
  isBoneDescendant,
  isIdentityMatrix,
  nodeChain,
  partMatrixWith,
  poseAt,
  setupPose,
  stretchedMatrices,
  withKnownBones,
} from './pose'
import type { BoneWorlds } from './pose'
import { bentPath, jumps } from './skin'
import type {
  Bone,
  BoneId,
  BoneLocal,
  BoneNode,
  BoneProject,
  IkConstraint,
  PosePatch,
} from './types'

type BoneSetupPatch = Partial<Pick<Bone, 'x' | 'y' | 'rotation' | 'length'>>

function setupWorld(project: BoneProject): Map<BoneId, Matrix> {
  return boneWorldMatrices(project, setupPose(project))
}

function matrixAngle(matrix: Matrix): number {
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
}

/** The local values that put a bone at `world` under a parent at `parentWorld`; rotation near `near`. */
function localFor(parentWorld: Matrix, world: Matrix, near: number): BoneLocal {
  const local = multiplyMatrices(invertMatrix(parentWorld) ?? IDENTITY, world)
  const rotation = matrixAngle(local)
  return { x: local.e, y: local.f, rotation: rotation + 360 * Math.round((near - rotation) / 360) }
}

function withBones(project: BoneProject, bones: Record<BoneId, Bone>): BoneProject {
  return { ...project, bones }
}

type PlaceDelta = Partial<Record<'x' | 'y' | 'rotation', number>>

function placeDelta(before: BoneLocal, after: BoneLocal): PlaceDelta | null {
  const delta: PlaceDelta = {}
  for (const key of ['x', 'y', 'rotation'] as const) {
    if (after[key] !== before[key]) delta[key] = after[key] - before[key]
  }
  return Object.keys(delta).length > 0 ? delta : null
}

/**
 * Shifts the `x`, `y` and `rotation` tracks of every bone and node whose setup place changed
 * from `before` to `after` by the same change, so their animation keeps its shape
 * (docs/spec/svg-bones.md, Editing). A layer's scale keys scale by its setup scale's factor,
 * or by `givenScales` for the layers it names.
 */
type ScaleFactors = Partial<Record<'scaleX' | 'scaleY', number>>

function shiftTracks(
  before: BoneProject,
  after: BoneProject,
  givenScales?: ReadonlyMap<NodeId, ScaleFactors>,
): BoneProject {
  if (after.tracks.length === 0) return after
  const bones = new Map<BoneId, PlaceDelta>()
  for (const [id, bone] of Object.entries(after.bones ?? {})) {
    const old = before.bones?.[id]
    const delta = old && old !== bone ? placeDelta(old, bone) : null
    if (delta) bones.set(id, delta)
  }
  const nodes = new Map<NodeId, PlaceDelta>()
  // a layer's scale keys are scaled by the same factor as its scale
  const scales = new Map<NodeId, ScaleFactors>()
  if (after.nodes !== before.nodes) {
    for (const [id, node] of Object.entries(after.nodes)) {
      const old = before.nodes[id]
      if (!old || old.transform === node.transform) continue
      const delta = placeDelta(old.transform, node.transform)
      if (delta) nodes.set(id, delta)
      let factor: ScaleFactors = {}
      if (givenScales?.has(id)) factor = givenScales.get(id)!
      else
        for (const key of ['scaleX', 'scaleY'] as const)
          if (node.transform[key] !== old.transform[key] && old.transform[key] !== 0)
            factor[key] = node.transform[key] / old.transform[key]
      if (Object.keys(factor).length > 0) scales.set(id, factor)
    }
  }
  if (bones.size === 0 && nodes.size === 0 && scales.size === 0) return after
  let changed = false
  const tracks = after.tracks.map((track) => {
    if (
      track.boneId === undefined &&
      (track.property === 'scaleX' || track.property === 'scaleY')
    ) {
      const factor = scales.get(track.nodeId)?.[track.property]
      if (!factor) return track
      changed = true
      return {
        ...track,
        keyframes: track.keyframes.map((keyframe) =>
          typeof keyframe.value === 'number'
            ? { ...keyframe, value: keyframe.value * factor }
            : keyframe,
        ),
      }
    }
    const delta = track.boneId === undefined ? nodes.get(track.nodeId) : bones.get(track.boneId)
    const shift = delta?.[track.property as keyof PlaceDelta]
    if (!shift) return track
    changed = true
    return {
      ...track,
      keyframes: track.keyframes.map((keyframe) =>
        typeof keyframe.value === 'number'
          ? { ...keyframe, value: keyframe.value + shift }
          : keyframe,
      ),
    }
  })
  return changed ? { ...after, tracks } : after
}

/** The tip of a bone in the setup pose, in artboard space (for snapping a new child to it). */
export function boneTip(project: BoneProject, boneId: BoneId): Vec2 | null {
  const bone = project.bones?.[boneId]
  const world = setupWorld(project).get(boneId)
  return bone && world ? applyMatrix(world, { x: bone.length, y: 0 }) : null
}

/** A bone from `from` (its pivot) to `to` (its tip), both in artboard space. */
export function addBone(
  project: BoneProject,
  bone: { id: BoneId; name: string; parentId: BoneId | null; from: Vec2; to: Vec2 },
): BoneProject {
  const bones = project.bones ?? {}
  const parentId = bone.parentId && bones[bone.parentId] ? bone.parentId : null
  const parentWorld = (parentId && setupWorld(project).get(parentId)) || IDENTITY
  const pivot = applyMatrix(invertMatrix(parentWorld) ?? IDENTITY, bone.from)
  const dx = bone.to.x - bone.from.x
  const dy = bone.to.y - bone.from.y
  const length = Math.hypot(dx, dy)
  const rotation =
    length === 0 ? 0 : (Math.atan2(dy, dx) * 180) / Math.PI - matrixAngle(parentWorld)
  return {
    ...project,
    bones: {
      ...bones,
      [bone.id]: {
        id: bone.id,
        name: bone.name,
        parentId,
        x: pivot.x,
        y: pivot.y,
        rotation,
        length,
      },
    },
    boneOrder: [...(project.boneOrder ?? []).filter((id) => id !== bone.id), bone.id],
  }
}

export function renameBone(project: BoneProject, boneId: BoneId, name: string): BoneProject {
  const bone = project.bones?.[boneId]
  if (!bone || bone.name === name) return project
  return withBones(project, { ...project.bones, [boneId]: { ...bone, name } })
}

/**
 * Deletes a bone: its children move to its parent keeping their world place, its parts are
 * detached keeping their look in `view` (the view on screen, as `detachNodes`), its tracks
 * and every IK constraint using it go. A path that bends over it stays on its other bones.
 */
export function removeBone(
  project: BoneProject,
  boneId: BoneId,
  view: BoneView = DESIGN_VIEW,
): BoneProject {
  const { [boneId]: bone, ...others } = project.bones ?? {}
  if (!bone) return project
  const nodes = { ...project.nodes }
  for (const node of Object.values(nodes))
    if (node.type === 'path' && bendBones(project, node)?.includes(boneId))
      nodes[node.id] = withKnownBones(node, others)
  const parts = Object.values(nodes)
    .filter((node) => node.boneId === boneId)
    .map((node) => node.id)
  // their look is matched in the document after the deletion (its IK gone too)
  const after = removeBoneOnly(withBone({ ...project, nodes }, parts, null), boneId)
  return keepLook(project, after, parts, view)
}

function removeBoneOnly(project: BoneProject, boneId: BoneId): BoneProject {
  const bones = project.bones ?? {}
  const bone = bones[boneId]!
  const world = setupWorld(project)
  const parentId = bone.parentId && bones[bone.parentId] ? bone.parentId : null
  const parentWorld = (parentId && world.get(parentId)) || IDENTITY

  const nextBones: Record<BoneId, Bone> = {}
  for (const [id, item] of Object.entries(bones)) {
    if (id === boneId) continue
    nextBones[id] =
      item.parentId === boneId
        ? { ...item, parentId, ...localFor(parentWorld, world.get(id)!, item.rotation) }
        : item
  }
  return shiftTracks(
    project,
    withoutIk(
      {
        ...project,
        bones: nextBones,
        boneOrder: (project.boneOrder ?? []).filter((id) => id !== boneId),
        tracks: project.tracks.filter((track) => track.boneId !== boneId),
      },
      (constraint) => constraint.targetId === boneId || constraint.boneIds.includes(boneId),
    ),
  )
}

/** `project` without the constraints `gone` picks and the tracks that key their mix and bend. */
function withoutIk(project: BoneProject, gone: (constraint: IkConstraint) => boolean) {
  const removed = (project.ik ?? []).filter(gone)
  if (removed.length === 0) return project
  const keyBones = new Set(removed.map(ikKeyBoneId))
  return {
    ...project,
    ik: (project.ik ?? []).filter((constraint) => !gone(constraint)),
    tracks: project.tracks.filter(
      (track) => !(keyBones.has(track.boneId!) && IK_PROPERTIES.has(track.property)),
    ),
  }
}

/** Moves a bone under `parentId` (null: a root) keeping its world place; refuses its own descendant. */
export function reparentBone(
  project: BoneProject,
  boneId: BoneId,
  parentId: BoneId | null,
): BoneProject {
  const bones = project.bones ?? {}
  const bone = bones[boneId]
  if (!bone || bone.parentId === parentId) return project
  if (
    parentId !== null &&
    (!bones[parentId] || parentId === boneId || isBoneDescendant(project, parentId, boneId))
  )
    return project
  const world = setupWorld(project)
  const parentWorld = (parentId && world.get(parentId)) || IDENTITY
  return shiftTracks(
    project,
    withBones(project, {
      ...bones,
      [boneId]: { ...bone, parentId, ...localFor(parentWorld, world.get(boneId)!, bone.rotation) },
    }),
  )
}

/**
 * The attached nodes of `boneIds` that are not inside another of them (those move with their
 * group). A path that bends over another bone too stays: the bones are being fitted to it.
 */
function outermostParts(project: BoneProject, boneIds: Set<BoneId>): BoneNode[] {
  const parts = Object.values(project.nodes).filter(
    (node) =>
      node.boneId &&
      (bendBones(project, node) ?? [node.boneId]).every((boneId) => boneIds.has(boneId)),
  )
  const ids = new Set(parts.map((node) => node.id))
  return parts.filter((node) => {
    const seen = new Set<NodeId>([node.id])
    let parent = findParentId(project, node.id)
    while (parent && !seen.has(parent)) {
      if (ids.has(parent)) return false
      seen.add(parent)
      parent = findParentId(project, parent)
    }
    return true
  })
}

/** `M' = P⁻¹ · Δ · P · M`: the node carried rigidly by `delta` (artboard space), its anchor kept. */
function carryNode(project: BoneProject, node: BoneNode, delta: Matrix): BoneNode {
  const parent = getNodeParentWorldMatrix(project, node.id)
  const parentInverse = invertMatrix(parent)
  if (!parentInverse) return node
  return nodeWithOwnMatrix(
    node,
    multiplyMatrices(
      multiplyMatrices(multiplyMatrices(parentInverse, delta), parent),
      matrixForTransform(node.transform),
    ),
  )
}

/** The node with `matrix` as its own transform; its anchor and whole turns kept. */
function nodeWithOwnMatrix(node: BoneNode, matrix: Matrix): BoneNode {
  const { transform } = decomposeMatrix(matrix)
  // Whole turns are kept, so the rotation (and its track shift) is the change, not a wrap.
  const rotation =
    transform.rotation + 360 * Math.round((node.transform.rotation - transform.rotation) / 360)
  return {
    ...node,
    transform: compensateTransformForAnchor(
      { ...transform, rotation },
      node.transform.anchorX,
      node.transform.anchorY,
    ),
  }
}

/**
 * Changes a bone's setup values. `carry: true` carries its parts and those of its descendants
 * rigidly (children follow by the hierarchy); `carry: false` (Alt) moves only the bone: its
 * children keep their world place and the parts stay where they are.
 */
export function setBoneSetup(
  project: BoneProject,
  boneId: BoneId,
  patch: BoneSetupPatch,
  options: { carry: boolean },
): BoneProject {
  const bones = project.bones ?? {}
  const bone = bones[boneId]
  if (!bone) return project
  const changed = { ...bone, ...patch }
  const next = withBones(project, { ...bones, [boneId]: changed })
  const before = setupWorld(project)
  const after = setupWorld(next)

  if (!options.carry) {
    const nextBones = { ...next.bones }
    const boneAfter = after.get(boneId)!
    for (const [id, item] of Object.entries(bones)) {
      if (item.parentId === boneId && id !== boneId) {
        nextBones[id] = { ...item, ...localFor(boneAfter, before.get(id)!, item.rotation) }
      }
    }
    return shiftTracks(project, withBones(next, nextBones))
  }

  const delta = multiplyMatrices(after.get(boneId)!, invertMatrix(before.get(boneId)!) ?? IDENTITY)
  if (isIdentityMatrix(delta, 1e-12)) return shiftTracks(project, next)
  const subtree = new Set([
    boneId,
    ...Object.keys(bones).filter((id) => isBoneDescendant(project, id, boneId)),
  ])
  const parts = outermostParts(project, subtree)
  if (parts.length === 0) return shiftTracks(project, next)
  const nodes = { ...project.nodes }
  for (const node of parts) nodes[node.id] = carryNode(project, node, delta)
  return shiftTracks(project, { ...next, nodes })
}

/** Puts a bone's pivot at `point` (artboard space) in the setup pose. */
export function moveBoneTo(
  project: BoneProject,
  boneId: BoneId,
  point: Vec2,
  options: { carry: boolean },
): BoneProject {
  const bone = project.bones?.[boneId]
  if (!bone) return project
  const parentWorld = (bone.parentId && setupWorld(project).get(bone.parentId)) || IDENTITY
  const local = applyMatrix(invertMatrix(parentWorld) ?? IDENTITY, point)
  return setBoneSetup(project, boneId, { x: local.x, y: local.y }, options)
}

/** Everything in front of a node's own matrix as drawn: its groups as drawn, then its bone matrix. */
function frontMatrix(project: BoneProject, id: NodeId, worlds: BoneWorlds): Matrix {
  const parentId = findParentId(project, id)
  return multiplyMatrices(
    parentId ? drawnMatrix(project, parentId, worlds) : IDENTITY,
    partMatrixWith(project, id, worlds.now, worlds.setup),
  )
}

const sameMatrix = (a: Matrix, b: Matrix) =>
  (['a', 'b', 'c', 'd', 'e', 'f'] as const).every((key) => Math.abs(a[key] - b[key]) < 1e-9)

/**
 * What is on screen, as `displayProjectAt` draws it: animated layers at `time`, and the bones
 * in the setup pose with IK solved (Design mode) or at `time` (Animate mode).
 */
export interface BoneView {
  time: number
  setupPose: boolean
  /**
   * A pose preview on screen (posed with auto-key off), as `displayProjectAt` takes it. The
   * look kept is the one shown with it; an edit ends the preview.
   */
  patch?: PosePatch
}

/** Design mode's view at the start, the one the agent's ops act in. */
export const DESIGN_VIEW: BoneView = { time: 0, setupPose: true }

function shownIn(project: BoneProject, view: BoneView) {
  const pose = poseAt(project, view.setupPose ? null : view.time, view.patch)
  return {
    project: sampledProjectAt(project, view.time),
    worlds: {
      now: stretchedMatrices(boneWorldMatrices(project, pose), pose),
      setup: setupWorld(project),
    },
  }
}

/**
 * The own transform that shows as `shown` once its animated values are put back: places and
 * turns change by the same amount, scales by the same factor (their keys too, shiftTracks);
 * the skew, never animated, is the shown one (none when `shown` has none). The factor is the
 * shown scales' (`scales`), so keys carry it even where the setup scale is 0.
 */
function baseFor(
  node: BoneNode,
  before: Transform,
  shown: Transform,
): { node: BoneNode; scales: ScaleFactors } {
  const transform: Transform = { ...node.transform }
  const scales: ScaleFactors = {}
  for (const key of ['x', 'y', 'rotation', 'anchorX', 'anchorY'] as const)
    transform[key] += shown[key] - before[key]
  for (const key of ['scaleX', 'scaleY'] as const) {
    if (shown[key] === before[key]) continue
    if (before[key] === 0) transform[key] = shown[key]
    else {
      scales[key] = shown[key] / before[key]
      transform[key] *= scales[key]
    }
  }
  if (shown.skewX) transform.skewX = shown.skewX
  else delete transform.skewX
  return { node: { ...node, transform }, scales }
}

/**
 * `after` is `before` with the bone of `ids` set or removed (and perhaps a bone deleted).
 * Rewrites the own transform of each of `ids`, and of the attached nodes inside them, so
 * that they look in `after` as they did in `before`, in the view on screen (svg-bones.md,
 * Binding); their `x`, `y` and `rotation` tracks shift by the same change.
 */
function keepLook(
  before: BoneProject,
  after: BoneProject,
  ids: NodeId[],
  view: BoneView,
): BoneProject {
  if (ids.length === 0) return after
  const old = shownIn(before, view)
  // the edit ends a pose preview (the editor drops it with any change to the document), so
  // the result is placed in the pose shown after it
  const now = shownIn(after, { time: view.time, setupPose: view.setupPose })
  const shownNodes = { ...now.project.nodes }
  const shown = { ...now.project, nodes: shownNodes }
  const nodes = { ...after.nodes }
  // a path shown bent keeps that outline as its own
  const bend = (id: NodeId, d: string) => {
    const bent = bentPath(before, id, old.project, old.worlds, d)
    return bent?.moved ? serializeEditablePath(bent.path) : d
  }
  const bending = new Set(ids.filter((id) => bendBones(before, before.nodes[id]!)))
  for (const id of bending) {
    const node = nodes[id]
    if (node?.type === 'path') nodes[id] = { ...node, d: bend(id, node.d) }
  }
  const tracks = after.tracks.map((track) =>
    track.property === 'pathD' && bending.has(track.nodeId)
      ? {
          ...track,
          // bent, keys of two shapes may fit each other: they jump as before
          keyframes: track.keyframes.map((key, index, keys) => ({
            ...key,
            value: bend(track.nodeId, String(key.value)),
            ...(keys[index + 1] && jumps(key, keys[index + 1]!)
              ? { easing: { kind: 'hold' as const } }
              : {}),
          })),
        }
      : track,
  )
  const scales = new Map<NodeId, ScaleFactors>()
  const rebound = new Set(ids)
  const affected = Object.keys(before.nodes)
    .map((id) => nodeChain(before, id))
    .filter(
      (chain) =>
        (rebound.has(chain.at(-1)!) || before.nodes[chain.at(-1)!]!.boneId) &&
        chain.some((id) => rebound.has(id)),
    )
    .sort((a, b) => a.length - b.length)
    .map((chain) => chain.at(-1)!)
  for (const id of affected) {
    if (!nodes[id]) continue
    const front = frontMatrix(shown, id, now.worlds)
    if (sameMatrix(front, frontMatrix(old.project, id, old.worlds))) continue
    const inverse = invertMatrix(front)
    if (!inverse) continue
    const was = shownNodes[id]!
    shownNodes[id] = nodeWithOwnMatrix(
      was,
      multiplyMatrices(inverse, drawnMatrix(old.project, id, old.worlds)),
    )
    const based = baseFor(nodes[id]!, was.transform, shownNodes[id]!.transform)
    nodes[id] = based.node
    scales.set(id, based.scales)
  }
  return shiftTracks(after, { ...after, nodes, tracks }, scales)
}

function withBone(project: BoneProject, ids: NodeId[], boneId: BoneId | null): BoneProject {
  const nodes = { ...project.nodes }
  for (const id of ids) {
    const {
      boneId: _old,
      bendBoneIds: _bones,
      ...node
    } = nodes[id] as BoneNode & { bendBoneIds?: BoneId[] }
    nodes[id] = (boneId ? { ...node, boneId } : node) as BoneNode
  }
  return { ...project, nodes }
}

/**
 * Attaches existing nodes to an existing bone; they keep their look in `view`, the view on
 * screen (default: Design mode's).
 */
export function attachNodes(
  project: BoneProject,
  nodeIds: NodeId[],
  boneId: BoneId,
  view: BoneView = DESIGN_VIEW,
): BoneProject {
  if (!project.bones?.[boneId]) return project
  const ids = nodeIds.filter((id) => project.nodes[id] && project.nodes[id].boneId !== boneId)
  if (ids.length === 0) return project
  return keepLook(project, withBone(project, ids, boneId), ids, view)
}

/**
 * The paths of `nodeIds` that are on a bone bend over `boneIds` too; none of them: rigid again.
 * The shares of its points follow from the setup pose, where nothing moves.
 */
export function setBendBones(
  project: BoneProject,
  nodeIds: NodeId[],
  boneIds: BoneId[],
): BoneProject {
  let nodes = project.nodes
  for (const id of nodeIds) {
    const node = nodes[id]
    if (node?.type !== 'path' || !node.boneId) continue
    const next = withKnownBones({ ...node, bendBoneIds: boneIds }, project.bones ?? {})
    if (next.bendBoneIds?.join('\0') === node.bendBoneIds?.join('\0')) continue
    nodes = { ...nodes, [id]: next }
  }
  return nodes === project.nodes ? project : { ...project, nodes }
}

/** Detaches nodes from their bones; they keep their look in `view`, as `attachNodes`. */
export function detachNodes(
  project: BoneProject,
  nodeIds: NodeId[],
  view: BoneView = DESIGN_VIEW,
): BoneProject {
  const ids = nodeIds.filter((id) => project.nodes[id]?.boneId !== undefined)
  if (ids.length === 0) return project
  return keepLook(project, withBone(project, ids, null), ids, view)
}

/**
 * A constraint for `boneId` and its parent (or the bone alone when it has none or `oneBone`),
 * with a new zero-length root target bone, `<bone> target`, at the chain's tip. The bend
 * follows the limb as drawn, so adding IK moves nothing. Refused when a bone of the chain is
 * already in a constraint.
 */
export function addIk(
  project: BoneProject,
  options: {
    id: string
    targetId: BoneId
    boneId: BoneId
    oneBone?: boolean
    mix?: number
    softness?: number
  },
): BoneProject {
  const bones = project.bones ?? {}
  const bone = bones[options.boneId]
  if (!bone || bones[options.targetId]) return project
  const parentId = !options.oneBone && bone.parentId && bones[bone.parentId] ? bone.parentId : null
  const boneIds: IkConstraint['boneIds'] = parentId ? [parentId, bone.id] : [bone.id]
  const used = new Set((project.ik ?? []).flatMap((constraint) => constraint.boneIds))
  if (boneIds.some((id) => used.has(id))) return project

  const world = setupWorld(project)
  const tip = applyMatrix(world.get(bone.id)!, { x: bone.length, y: 0 })
  let bend: 1 | -1 = 1
  if (parentId) {
    const pivot = applyMatrix(world.get(parentId)!, { x: 0, y: 0 })
    const elbow = applyMatrix(world.get(bone.id)!, { x: 0, y: 0 })
    const cross = (tip.x - pivot.x) * (elbow.y - pivot.y) - (tip.y - pivot.y) * (elbow.x - pivot.x)
    if (cross < 0) bend = -1
  }
  const target: Bone = {
    id: options.targetId,
    name: `${bone.name} target`,
    parentId: null,
    x: tip.x,
    y: tip.y,
    rotation: 0,
    length: 0,
  }
  const next = {
    ...project,
    bones: { ...bones, [target.id]: target },
    boneOrder: [...(project.boneOrder ?? []), target.id],
    ik: [
      ...(project.ik ?? []),
      { id: options.id, name: `${bone.name} IK`, boneIds, targetId: target.id, bend },
    ],
  }
  return setIk(next, options.id, { mix: options.mix, softness: options.softness })
}

/** Removes a constraint and its mix and bend keys; its target bone stays. */
export function removeIk(project: BoneProject, ikId: string): BoneProject {
  return withoutIk(project, (constraint) => constraint.id === ikId)
}

/**
 * Sets a constraint's own mix (clamped to 0–1), softness (at least 0, two bones only) and
 * bend; defaults are left out, as files write them (svg-bones.md, Model).
 */
export function setIk(
  project: BoneProject,
  ikId: string,
  settings: { mix?: number; softness?: number; bend?: 1 | -1 },
): BoneProject {
  const ik = project.ik ?? []
  const old = ik.find((constraint) => constraint.id === ikId)
  if (!old) return project
  const { mix: _mix, softness: _softness, ...rest } = old
  const mix = Math.min(1, Math.max(0, settings.mix ?? old.mix ?? 1))
  const softness = old.boneIds.length === 2 ? (settings.softness ?? old.softness ?? 0) : 0
  const next: IkConstraint = {
    ...rest,
    bend: settings.bend ?? old.bend,
    ...(mix < 1 ? { mix } : {}),
    ...(softness > 0 ? { softness } : {}),
  }
  if (next.bend === old.bend && next.mix === old.mix && next.softness === old.softness)
    return project
  return { ...project, ik: ik.map((constraint) => (constraint === old ? next : constraint)) }
}

export function flipIkBend(project: BoneProject, ikId: string): BoneProject {
  const constraint = project.ik?.find((item) => item.id === ikId)
  return constraint ? setIk(project, ikId, { bend: constraint.bend === 1 ? -1 : 1 }) : project
}
