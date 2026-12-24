// SPDX-License-Identifier: Apache-2.0
/**
 * Make and Release clipping mask (docs/spec/svg-effects.md, Clipping), for the Edit menu and
 * the agent's `clip` and `releaseClip` ops.
 */
import { clipGroupOf, clipRefusal, maskGroupOf, maskRefusal, type MaskMode } from '../model/clip'
import { createGroup } from '../model/factories'
import type { GroupNode, NodeId, Project } from '../model/types'
import type { Command } from './commands'
import type { Editor } from './editor.svelte'
import { topLevelIds } from './editor-actions'
import { GroupCommand } from './structure-commands'

/** Groups the layers into a clipping group; their top-most layer is the clipping shape. */
export function MakeClipCommand(ids: NodeId[], group: GroupNode): Command {
  const grouping = GroupCommand(ids, { ...group, clip: true })
  return {
    label: 'Make clipping mask',
    apply: (project) => (clipRefusal(project, ids) ? project : grouping.apply(project)),
    invert: (project) => project,
  }
}

/** The group stays and draws its clipping shape again. */
export function ReleaseClipCommand(groupId: NodeId): Command {
  return {
    label: 'Release clipping mask',
    apply(project) {
      const group = project.nodes[groupId]
      if (group?.type !== 'group' || !group.clip) return project
      const { clip: _clip, ...released } = group
      return { ...project, nodes: { ...project.nodes, [groupId]: released } }
    },
    invert: (project) => project,
  }
}

const selectionTargets = (editor: Editor) =>
  topLevelIds(editor.document.project, editor.selection.selectedIds)

export function canMakeClip(editor: Editor): boolean {
  return clipRefusal(editor.document.project, selectionTargets(editor)) === null
}

export function makeClipSelection(editor: Editor): void {
  const ids = selectionTargets(editor)
  if (clipRefusal(editor.document.project, ids)) return
  const group = createGroup({ id: crypto.randomUUID(), name: 'Clip group' })
  editor.document.execute(MakeClipCommand(ids, group))
  if (editor.document.project.nodes[group.id]) editor.selection.select([group.id])
}

/** The clipping groups the selection is, or is inside. */
function releasable(project: Project, ids: readonly NodeId[]): NodeId[] {
  return [...new Set(ids.flatMap((id) => clipGroupOf(project, id)?.id ?? []))]
}

export function canReleaseClip(editor: Editor): boolean {
  return releasable(editor.document.project, editor.selection.selectedIds).length > 0
}

/** Groups the layers into a masked group; their top-most layer becomes the mask. */
export function MakeMaskCommand(ids: NodeId[], group: GroupNode, mode: MaskMode): Command {
  const grouping = GroupCommand(ids, { ...group, mask: mode })
  return {
    label: 'Make opacity mask',
    apply: (project) => (maskRefusal(project, ids) ? project : grouping.apply(project)),
    invert: (project) => project,
  }
}

/** The group stays and draws its mask layer again. */
export function ReleaseMaskCommand(groupId: NodeId): Command {
  return {
    label: 'Release opacity mask',
    apply(project) {
      const group = project.nodes[groupId]
      if (group?.type !== 'group' || !group.mask) return project
      const { mask: _mask, ...released } = group
      return { ...project, nodes: { ...project.nodes, [groupId]: released } }
    },
    invert: (project) => project,
  }
}

/** Sets the mode of masked groups; other layers stay as they are. */
export function SetMaskModeCommand(groupIds: readonly NodeId[], mode: MaskMode): Command {
  return {
    label: 'Set mask mode',
    apply(project) {
      const nodes = { ...project.nodes }
      for (const id of groupIds) {
        const group = nodes[id]
        if (group?.type === 'group' && group.mask) nodes[id] = { ...group, mask: mode }
      }
      return { ...project, nodes }
    },
    invert: (project) => project,
  }
}

export function canMakeMask(editor: Editor): boolean {
  return maskRefusal(editor.document.project, selectionTargets(editor)) === null
}

export function makeMaskSelection(editor: Editor): void {
  const ids = selectionTargets(editor)
  if (maskRefusal(editor.document.project, ids)) return
  const group = createGroup({ id: crypto.randomUUID(), name: 'Mask group' })
  editor.document.execute(MakeMaskCommand(ids, group, 'luminance'))
  if (editor.document.project.nodes[group.id]) editor.selection.select([group.id])
}

function maskedGroups(project: Project, ids: readonly NodeId[]): NodeId[] {
  return [...new Set(ids.flatMap((id) => maskGroupOf(project, id)?.id ?? []))]
}

export function canReleaseMask(editor: Editor): boolean {
  return maskedGroups(editor.document.project, editor.selection.selectedIds).length > 0
}

export function releaseMaskSelection(editor: Editor): void {
  const commands = maskedGroups(editor.document.project, editor.selection.selectedIds).map(
    ReleaseMaskCommand,
  )
  if (commands.length === 0) return
  editor.document.execute({
    label: 'Release opacity mask',
    apply: (project) => commands.reduce((next, command) => command.apply(next), project),
    invert: (project) => project,
  })
}

export function releaseClipSelection(editor: Editor): void {
  const groups = releasable(editor.document.project, editor.selection.selectedIds)
  if (groups.length === 0) return
  const commands = groups.map(ReleaseClipCommand)
  editor.document.execute({
    label: 'Release clipping mask',
    apply: (project) => commands.reduce((next, command) => command.apply(next), project),
    invert: (project) => project,
  })
}
