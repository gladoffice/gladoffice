// SPDX-License-Identifier: Apache-2.0
// Undoable bone commands (docs/spec/svg-bones.md, Editing), one undo step each. They wrap the
// pure edits of `bones/edit.ts`; a refused or empty edit leaves the project as it was, so it
// adds no history entry.
import {
  addBone,
  addIk,
  attachNodes,
  detachNodes,
  flipIkBend,
  moveBoneTo,
  removeBone,
  removeIk,
  renameBone,
  reparentBone,
  setBendBones,
  setBoneSetup,
  setIk,
} from '../bones/edit'
import type { BoneView } from '../bones/edit'
import type { BoneLocal } from '../bones/types'
import type { Bone, BoneId, NodeId, Project, Vec2 } from '../model/types'
import type { Command } from './commands'

type BoneSetupPatch = Partial<Pick<Bone, 'x' | 'y' | 'rotation' | 'length'>>

function command(label: string, apply: (project: Project) => Project, mergeKey?: string): Command {
  return {
    label,
    ...(mergeKey ? { mergeKey } : {}),
    apply,
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

/** A bone from `from` (its pivot) to `to` (its tip), both in artboard space. */
export function AddBoneCommand(bone: {
  id: BoneId
  name: string
  parentId: BoneId | null
  from: Vec2
  to: Vec2
}): Command {
  return command('Add bone', (project) =>
    project.bones?.[bone.id] ? project : addBone(project, bone),
  )
}

export function RenameBoneCommand(boneId: BoneId, name: string): Command {
  return command('Rename bone', (project) => renameBone(project, boneId, name))
}

/**
 * Children move to the bone's parent, parts are detached, its tracks and IK go. `view`: the
 * view on screen, in which the detached parts keep their look (default: Design mode's).
 */
export function RemoveBoneCommand(boneId: BoneId, view?: BoneView): Command {
  return command('Delete bone', (project) => removeBone(project, boneId, view))
}

/** Keeps the bone's world place; refused under its own descendant. */
export function ReparentBoneCommand(boneId: BoneId, parentId: BoneId | null): Command {
  return command('Reparent bone', (project) => reparentBone(project, boneId, parentId))
}

/**
 * Design mode: changes the setup pose. `carry` (the default drag) carries the parts and the
 * child bones; without it (Alt) only the bone moves.
 */
export function SetBoneSetupCommand(
  boneId: BoneId,
  patch: BoneSetupPatch,
  options: { carry: boolean; mergeKey?: string },
): Command {
  return command(
    'Change bone',
    (project) => setBoneSetup(project, boneId, patch, options),
    options.mergeKey,
  )
}

/** Design mode: puts the bone's pivot at `point` (artboard space). */
export function MoveBoneCommand(
  boneId: BoneId,
  point: Vec2,
  options: { carry: boolean; mergeKey?: string },
): Command {
  return command(
    'Move bone',
    (project) => moveBoneTo(project, boneId, point, options),
    options.mergeKey,
  )
}

/** `view`: the view on screen, in which the parts keep their look (default: Design mode's). */
export function AttachNodesCommand(nodeIds: NodeId[], boneId: BoneId, view?: BoneView): Command {
  return command('Attach to bone', (project) => attachNodes(project, nodeIds, boneId, view))
}

export function DetachNodesCommand(nodeIds: NodeId[], view?: BoneView): Command {
  return command('Detach from bone', (project) => detachNodes(project, nodeIds, view))
}

/** Paths on a bone bend over `boneIds` too, or are rigid again (none). */
export function SetBendBonesCommand(nodeIds: NodeId[], boneIds: BoneId[]): Command {
  return command('Bend with bones', (project) => setBendBones(project, nodeIds, boneIds))
}

/**
 * IK for `boneId` and its parent (or the bone alone), with a new target bone at the chain's
 * tip. `id` and `targetId` default to new ids, fixed when the command is made.
 */
export function AddIkCommand(options: {
  boneId: BoneId
  oneBone?: boolean
  id?: string
  targetId?: BoneId
}): Command & { ikId: string; targetId: BoneId } {
  const ikId = options.id ?? crypto.randomUUID()
  const targetId = options.targetId ?? crypto.randomUUID()
  return {
    ...command('Add IK', (project) =>
      addIk(project, { id: ikId, targetId, boneId: options.boneId, oneBone: options.oneBone }),
    ),
    ikId,
    targetId,
  }
}

/** Removes the constraint; its target bone stays. */
export function RemoveIkCommand(ikId: string): Command {
  return command('Remove IK', (project) => removeIk(project, ikId))
}

export function FlipIkBendCommand(ikId: string): Command {
  return command('Flip bend', (project) => flipIkBend(project, ikId))
}

/** A constraint's own mix, softness or bend (Properties › IK). */
export function SetIkCommand(
  ikId: string,
  settings: Parameters<typeof setIk>[2],
  mergeKey?: string,
): Command {
  return command('IK', (project) => setIk(project, ikId, settings), mergeKey)
}

/**
 * Animate mode: a bone's values at the playhead. The editor's auto-key path decides: a key on
 * the bone track when the track exists or auto-key is on, else a preview the next seek
 * discards. Applied on its own (outside an editor) it does nothing.
 */
export function SetBonePoseCommand(
  boneId: BoneId,
  values: Partial<BoneLocal>,
  mergeKey?: string,
): Command {
  return {
    ...command('Pose bone', (project) => project, mergeKey),
    bonePoseChange: { boneId, values },
  }
}
