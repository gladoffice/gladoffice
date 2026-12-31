// SPDX-License-Identifier: Apache-2.0
// Editor-level bone edits for the Bone tool, the canvas overlay and the panels
// (docs/spec/svg-bones.md, Editing): Design mode edits the setup pose, Animate mode keys
// (or previews) values at the playhead.
import { boneTip } from '../bones/edit'
import type { BoneView } from '../bones/edit'
import {
  boneWorldMatrices,
  IDENTITY,
  ikKeyBoneId,
  ikSettingsAt,
  setupPose,
  stretchedMatrices,
  validIk,
} from '../bones/pose'
import type { BoneLocal, Pose } from '../bones/types'
import { applyMatrix, invertMatrix } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { Bone, BoneId, NodeId, Project, Vec2 } from '../model/types'
import {
  AddBoneCommand,
  AddIkCommand,
  AttachNodesCommand,
  DetachNodesCommand,
  MoveBoneCommand,
  RemoveBoneCommand,
  SetBendBonesCommand,
  SetBonePoseCommand,
  SetBoneSetupCommand,
  SetIkCommand,
} from './bone-commands'
import type { Editor } from './editor.svelte'
import { isTrackOf, SetKeyframeCommand } from './track-commands'

/** A Bone-tool drag that starts this close (screen pixels) to the selected bone's tip starts at the tip. */
export const BONE_TIP_SNAP_PX = 8

export interface BoneEditOptions {
  /** Design mode: carry parts and child bones (false while Alt is held). Default true. */
  carry?: boolean
  /** Edits with the same key (one drag) are one undo step. */
  mergeKey?: string
}

export interface BoneRotateOptions extends BoneEditOptions {
  /** Rounds the bone's rotation to a multiple of this many degrees (Shift: 15). */
  snapDegrees?: number
}

type BoneValuesPatch = Partial<Pick<Bone, 'length'> & BoneLocal>

function angleOf(matrix: Matrix): number {
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
}

/** The pose the pointer acts on: the setup pose in Design mode, the shown pose in Animate. */
function workingPose(editor: Editor): { project: Project; pose: Pose } {
  const project = editor.document.project
  return {
    project,
    pose: editor.mode.mode === 'design' ? setupPose(project) : editor.displayedPose,
  }
}

/** The parent bone's matrix, stretched as its children are placed on it. */
function parentWorld(project: Project, pose: Pose, boneId: BoneId): Matrix {
  const parentId = project.bones?.[boneId]?.parentId
  const worlds = stretchedMatrices(boneWorldMatrices(project, pose), pose)
  return (parentId && worlds.get(parentId)) || IDENTITY
}

/** The IK target that moves when `boneId` (a bone of that constraint's chain) is dragged. */
export function ikTargetOf(project: Project, boneId: BoneId): BoneId | null {
  return (
    validIk(project).find((constraint) => constraint.boneIds.includes(boneId))?.targetId ?? null
  )
}

/**
 * Bone tool: a bone from `from` to `to` (artboard space). With a bone selected it is that
 * bone's child, and a drag starting near its tip starts exactly there; a click (`from`
 * equal to `to`) makes a zero-length bone. The new bone is selected; its id is returned.
 */
export function addBoneByDrag(editor: Editor, from: Vec2, to: Vec2): BoneId {
  const project = editor.document.project
  const parentId = editor.selection.selectedBoneId
  const tip = parentId ? boneTip(project, parentId) : null
  const snap = BONE_TIP_SNAP_PX / (editor.viewport.zoom || 1)
  const start = tip && Math.hypot(from.x - tip.x, from.y - tip.y) <= snap ? tip : from
  const end = from.x === to.x && from.y === to.y ? start : to
  const id = crypto.randomUUID()
  const count = Object.keys(project.bones ?? {}).length
  editor.document.execute(
    AddBoneCommand({ id, name: `Bone ${count + 1}`, parentId, from: start, to: end }),
  )
  editor.selection.selectBone(id)
  return id
}

/**
 * Sets a bone's values. Design mode: the setup pose (carrying parts and children unless
 * `carry` is false). Animate mode: `x`, `y` and `rotation` at the playhead through the
 * auto-key path, `scaleX` too (no setup pose has a stretch); `length` is not animated and
 * always changes the setup.
 */
export function editBone(
  editor: Editor,
  boneId: BoneId,
  patch: BoneValuesPatch,
  options: BoneEditOptions = {},
): void {
  const carry = options.carry ?? true
  if (editor.mode.mode === 'design') {
    editor.document.execute(
      SetBoneSetupCommand(boneId, patch, { carry, mergeKey: options.mergeKey }),
    )
    return
  }
  const { length, ...values } = patch
  if (length !== undefined) {
    editor.document.execute(
      SetBoneSetupCommand(boneId, { length }, { carry: false, mergeKey: options.mergeKey }),
    )
  }
  if (Object.keys(values).length > 0) {
    editor.document.execute(
      SetBonePoseCommand(boneId, values as Partial<BoneLocal>, options.mergeKey),
    )
  }
}

/**
 * Drag of a bone's pivot: puts it at `point` (artboard space). Also how an IK target is
 * moved (in Animate mode its `x`/`y` are keyed, and the chain follows).
 */
export function moveBonePivot(
  editor: Editor,
  boneId: BoneId,
  point: Vec2,
  options: BoneEditOptions = {},
): void {
  const project = editor.document.project
  if (!project.bones?.[boneId]) return
  if (editor.mode.mode === 'design') {
    editor.document.execute(
      MoveBoneCommand(boneId, point, { carry: options.carry ?? true, mergeKey: options.mergeKey }),
    )
    return
  }
  const { pose } = workingPose(editor)
  const inverse = invertMatrix(parentWorld(project, pose, boneId)) ?? IDENTITY
  const local = applyMatrix(inverse, point)
  editor.document.execute(SetBonePoseCommand(boneId, { x: local.x, y: local.y }, options.mergeKey))
}

/**
 * Drag of a bone's body or tip: turns it about its pivot toward `point`. A bone inside an
 * IK chain moves the chain's target to `point` instead (the tip follows the pointer).
 */
export function rotateBoneToward(
  editor: Editor,
  boneId: BoneId,
  point: Vec2,
  options: BoneRotateOptions = {},
): void {
  const { project, pose } = workingPose(editor)
  const target = ikTargetOf(project, boneId)
  if (target) {
    moveBonePivot(editor, target, point, options)
    return
  }
  const local = pose[boneId]
  if (!local) return
  const parent = parentWorld(project, pose, boneId)
  const pivot = applyMatrix(parent, { x: local.x, y: local.y })
  const dx = point.x - pivot.x
  const dy = point.y - pivot.y
  if (Math.hypot(dx, dy) < 1e-9) return
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI - angleOf(parent)
  const unwrapped = angle + 360 * Math.round((local.rotation - angle) / 360)
  const snap = options.snapDegrees
  const rotation = snap && snap > 0 ? Math.round(unwrapped / snap) * snap : unwrapped
  editBone(editor, boneId, { rotation }, options)
}

/** Deletes a bone (one undo step) and drops it from the selection. */
export function deleteBone(editor: Editor, boneId: BoneId): void {
  editor.document.execute(RemoveBoneCommand(boneId, shownView(editor)))
  if (editor.selection.selectedBoneId === boneId) editor.selection.selectBone(null)
}

/** Properties › Add IK for a bone; returns the new constraint's and target's ids. */
export function addIkToBone(
  editor: Editor,
  boneId: BoneId,
  oneBone = false,
): { ikId: string; targetId: BoneId } | null {
  const command = AddIkCommand({ boneId, oneBone })
  editor.document.execute(command)
  return editor.document.project.ik?.some((constraint) => constraint.id === command.ikId)
    ? { ikId: command.ikId, targetId: command.targetId }
    : null
}

/**
 * Properties › IK Mix and Flip bend (svg-bones.md, Editing): Design mode sets the
 * constraint's own value; Animate mode keys it at the playhead when it has keys or auto-key
 * is on (a new track after 0 also keys the value before the edit at 0), else sets its own.
 */
export function setIkSetting(
  editor: Editor,
  ikId: string,
  property: 'ikMix' | 'ikBend',
  value: number,
  mergeKey?: string,
): void {
  const project = editor.document.project
  const constraint = project.ik?.find((item) => item.id === ikId)
  if (!constraint) return
  const target = { boneId: ikKeyBoneId(constraint) }
  const keyed = project.tracks.some(
    (track) => isTrackOf(track, target, property) && track.keyframes.length > 0,
  )
  const bend: 1 | -1 = value < 0 ? -1 : 1
  const mix = Math.min(1, Math.max(0, value))
  if (editor.mode.mode === 'design' || (!keyed && !editor.timeline.autoKey)) {
    editor.document.execute(SetIkCommand(ikId, property === 'ikMix' ? { mix } : { bend }, mergeKey))
    return
  }
  const time = editor.playback.currentTime
  const shown = ikSettingsAt(project, constraint, time)
  const keys = [
    ...(keyed || time === 0
      ? []
      : [SetKeyframeCommand(target, property, 0, property === 'ikMix' ? shown.mix : shown.bend)]),
    SetKeyframeCommand(target, property, time, property === 'ikMix' ? mix : bend),
  ]
  editor.document.execute({
    label: 'Set keyframe',
    ...(mergeKey ? { mergeKey } : {}),
    apply: (current) => keys.reduce((next, key) => key.apply(next), current),
    invert: (before) => before,
  })
  editor.timeline.revealBone(target.boneId)
}

/**
 * What the canvas shows: the playhead, the setup pose in Design mode, and a pose preview
 * (`displayProject`).
 */
function shownView(editor: Editor): BoneView {
  const patch = editor.posePatch
  return {
    time: editor.playback.currentTime,
    setupPose: editor.mode.mode === 'design',
    ...(patch ? { patch } : {}),
  }
}

/** Properties › Bends with: the path bends over `boneId` too, or no longer. */
export function toggleBendBone(editor: Editor, nodeId: NodeId, boneId: BoneId): void {
  const node = editor.document.project.nodes[nodeId]
  if (node?.type !== 'path') return
  const bones = node.bendBoneIds ?? []
  editor.document.execute(
    SetBendBonesCommand(
      [nodeId],
      bones.includes(boneId) ? bones.filter((id) => id !== boneId) : [...bones, boneId],
    ),
  )
}

/**
 * The Bone dropdown: attaches the nodes to `boneId`, or detaches them for null; they keep
 * their look as shown.
 */
export function setNodesBone(editor: Editor, nodeIds: NodeId[], boneId: BoneId | null): void {
  const view = shownView(editor)
  editor.document.execute(
    boneId === null ? DetachNodesCommand(nodeIds, view) : AttachNodesCommand(nodeIds, boneId, view),
  )
}
