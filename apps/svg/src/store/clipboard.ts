// SPDX-License-Identifier: Apache-2.0
// Cut, Copy and Paste of layers (docs/spec/svg-editor.md, Standard commands). Apart from
// editor-actions.ts, which the CLI loads too: the shared copy opens a channel.
import { sharedCopy } from '@gladoffice/platform/shared-copy'
import { findParentId, topLevelIds } from '../model/geometry'
import type { NodeId, SceneNode } from '../model/types'
import { AddSnapshotCommand, cloneSnapshot, collectSubtrees } from './editor-actions'
import { sourceOf } from './brought-content'
import type { ClipboardSnapshot, Editor } from './editor.svelte'
import { RemoveNodesCommand } from './structure-commands'

export const copied = sharedCopy<ClipboardSnapshot & { id: string }>('gladoffice-svg-layers')

/** on the system clipboard when layers are copied: the copy's id */
export const LAYERS_CLIPBOARD = 'application/x-gladoffice-svg-layers'

/** Whether a paste takes the copied layers: the clipboard has their mark or nothing at all, or
 * could not be marked with them. */
export function holdsLayers(clipboard: DataTransfer | null): boolean {
  const copy = copied.get()
  if (!copy) return false
  if (copied.unmarked() || !clipboard?.types.length) return true
  return clipboard.getData(LAYERS_CLIPBOARD) === copy.id
}

export const hasClipboardContent = (): boolean => copied.get() !== null

/** Copied nodes leave their bones behind: the clipboard may be pasted into another document. */
export function withoutBones(nodes: Record<NodeId, SceneNode>): Record<NodeId, SceneNode> {
  for (const node of Object.values(nodes)) {
    delete node.boneId
    if (node.type === 'path') delete node.bendBoneIds
  }
  return nodes
}

export function copySelection(editor: Editor): void {
  const project = editor.document.project
  const roots = topLevelIds(project, editor.selection.selectedIds)
  if (roots.length === 0) return
  const nodes = withoutBones(collectSubtrees(project, roots))
  copied.set({
    id: crypto.randomUUID(),
    roots,
    nodes,
    source: sourceOf(project, Object.values(nodes)),
    parents: Object.fromEntries(roots.map((id) => [id, findParentId(project, id)])),
  })
}

/** Pastes the copied layers; false when there are none. */
export function pasteClipboard(editor: Editor): boolean {
  const clipboard = copied.get()
  if (!clipboard) return false
  if (editor.pasted.id !== clipboard.id) editor.pasted = { id: clipboard.id, count: 0 }
  editor.pasted.count += 1
  const cloned = cloneSnapshot(clipboard, 10 * editor.pasted.count)
  // a parent this drawing does not have leaves its layer on top of the root layers
  const placements = new Map<NodeId, { parentId: NodeId | null; afterId: NodeId }>()
  clipboard.roots.forEach((oldId, index) => {
    placements.set(cloned.roots[index], {
      parentId: clipboard.parents[oldId] ?? null,
      afterId: oldId,
    })
  })
  editor.document.execute(AddSnapshotCommand(cloned, placements))
  // a paste nested too deep is refused
  if (editor.document.project.nodes[cloned.roots[0]!]) editor.selection.select(cloned.roots)
  return true
}

/** Copy, then delete, as one undo step for the delete. */
export function cutSelection(editor: Editor): void {
  const ids = editor.selection.selectedIds
  if (ids.length === 0) return
  copySelection(editor)
  const command = RemoveNodesCommand(ids)
  command.label = ids.length === 1 ? 'Cut layer' : 'Cut layers'
  editor.document.execute(command)
  editor.selection.clear()
}
