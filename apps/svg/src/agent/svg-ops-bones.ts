// SPDX-License-Identifier: Apache-2.0
// SVG op catalog, part 3 (svg-ops.ts): the `project -> project` step of the bones group's ops
// (docs/spec/svg-bones.md, Checks for agents).
import { OpError } from '@gladoffice/platform/op-catalog'
import {
  addBone,
  addIk,
  attachNodes,
  boneTip,
  detachNodes,
  flipIkBend,
  removeBone,
  removeIk,
  renameBone,
  reparentBone,
  setBendBones,
  setBoneSetup,
  setIk,
} from '../bones/edit'
import { isBoneDescendant } from '../bones/pose'
import { autoRig, autoRigNames } from '../library/auto-rig'
import type { BoneId, Vec2 } from '../model/types'
import {
  type Apply,
  boneOf,
  defined,
  freshId,
  ids,
  ikOf,
  n,
  nodesOf,
  s,
  trackOf,
  tryOp,
  usedIds,
} from './svg-ops-apply'
import type { SvgOpName } from './svg-ops-catalog'

export const BONE_APPLY = {
  addBone(project, op, context) {
    const parent = s(op, 'parent')
    if (parent !== undefined) boneOf(project, parent)
    const id = freshId(project, op.id, 'bone')
    const from = op.from as Vec2
    const to = (op.to as Vec2 | undefined) ?? from
    const count = Object.keys(project.bones ?? {}).length
    context.created.push(id)
    return addBone(project, {
      id,
      name: s(op, 'name') ?? `Bone ${count + 1}`,
      parentId: parent ?? null,
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
    })
  },
  setBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    let next = project
    if (op.name !== undefined) next = renameBone(next, bone.id, s(op, 'name')!)
    const patch = defined({
      x: n(op, 'x'),
      y: n(op, 'y'),
      rotation: n(op, 'rotation'),
      length: n(op, 'length'),
    })
    if (Object.keys(patch).length)
      next = setBoneSetup(next, bone.id, patch, { carry: op.carry !== false })
    return next
  },
  removeBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    return removeBone(project, bone.id)
  },
  reparentBone(project, op) {
    const bone = boneOf(project, s(op, 'id')!)
    const parent = op.parent as BoneId | null
    if (parent !== null) {
      boneOf(project, parent)
      if (parent === bone.id || isBoneDescendant(project, parent, bone.id))
        throw new OpError(
          `"${parent}" is "${bone.id}" or under it; a bone cannot go under itself.${tryOp({ op: 'reparentBone', id: bone.id, parent: null })}`,
        )
    }
    return reparentBone(project, bone.id, parent)
  },
  attach(project, op) {
    nodesOf(project, ids(op))
    const bone = boneOf(project, s(op, 'bone')!)
    const attached = attachNodes(project, ids(op), bone.id)
    if (op.bendWith === undefined) return attached
    const bendWith = op.bendWith as BoneId[]
    for (const id of bendWith) boneOf(project, id)
    const rigid = ids(op).filter((id) => project.nodes[id]!.type !== 'path')
    if (rigid.length && bendWith.length)
      throw new OpError(
        `only a path bends, and "${rigid[0]}" is a ${project.nodes[rigid[0]!]!.type}: turn it into one first.${tryOp({ op: 'toPath', ids: rigid })}`,
      )
    return setBendBones(attached, ids(op), bendWith)
  },
  detach(project, op) {
    nodesOf(project, ids(op))
    return detachNodes(project, ids(op))
  },
  addIk(project, op, context) {
    const bone = boneOf(project, s(op, 'bone')!)
    const taken = usedIds(project)
    const id = freshId(project, op.id, 'ik', taken)
    taken.add(id)
    const targetId = freshId(project, op.target, 'target', taken)
    const next = addIk(project, {
      id,
      targetId,
      boneId: bone.id,
      ...(op.oneBone === true ? { oneBone: true } : {}),
      mix: n(op, 'mix'),
      softness: n(op, 'softness'),
    })
    if (next === project) {
      const parentId = op.oneBone === true ? null : bone.parentId
      const existing = (project.ik ?? []).find((constraint) =>
        constraint.boneIds.some((id) => id === bone.id || id === parentId),
      )
      throw new OpError(
        `"${bone.id}" or its parent already has IK${existing ? ` ("${existing.id}", target "${existing.targetId}": key that target to move the limb)` : ''}; remove that constraint first.${tryOp({ op: 'removeIk', id: existing?.id ?? 'ik' })}`,
      )
    }
    context.created.push(id, targetId)
    const chain = next.ik!.find((constraint) => constraint.id === id)!.boneIds
    const ignored = chain.filter(
      (boneId) => trackOf(next, { boneId }, 'rotation')?.keyframes.length,
    )
    // below full mix the rotation keys are the FK pose the mix blends with
    if (ignored.length && (n(op, 'mix') ?? 1) >= 1)
      context.warnings.push({
        code: 'ik_ignores_keys',
        message: `the IK solves ${chain.join(' and ')}, so their rotation keys are ignored while it is on: ${ignored.map((b) => `${b} rotation`).join(', ')} (kept; removeIk brings them back, removeTrack drops them)`,
      })
    return next
  },
  setIk(project, op) {
    const ik = ikOf(project, s(op, 'id')!)
    if (op.mix === undefined && op.softness === undefined) throw new OpError('give mix or softness')
    return setIk(project, ik.id, { mix: n(op, 'mix'), softness: n(op, 'softness') })
  },
  removeIk(project, op) {
    return removeIk(project, ikOf(project, s(op, 'id')!).id)
  },
  flipBend(project, op) {
    const ik = ikOf(project, s(op, 'id')!)
    if (ik.boneIds.length !== 2) throw new OpError('only a two-bone limb has a bend to flip')
    return flipIkBend(project, ik.id)
  },
  autoRig(project, op, context) {
    if (Object.keys(project.bones ?? {}).length)
      throw new OpError('the drawing has bones already; removeBone them to rig it by layer names')
    const { missing } = autoRigNames(project)
    if (missing.length)
      throw new OpError(
        `no layer is named ${missing.join(', ')}: name the parts for the rig's bones (op rename)`,
      )
    const next = autoRig(project, op.view as 'side' | 'front' | undefined)
    if (next.asset!.view === 'side' && boneTip(next, 'foot-r')!.x < boneTip(next, 'shin-r')!.x)
      context.warnings.push({
        code: 'faces_left',
        message:
          'the feet point left; the motions are made for a side view facing right, so this one walks backwards',
      })
    return next
  },
} satisfies Partial<Record<SvgOpName, Apply>>
