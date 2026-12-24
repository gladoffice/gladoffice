// SPDX-License-Identifier: Apache-2.0
// The Assets button (docs/spec/svg-editor.md, SVG assets): an SVG asset picked in the
// shell's picker joins the drawing as one group of editable shapes, read as an opened
// file is, centred on the artboard and selected, in one undo step.
// The step is pure (`assetSnapshot`), so the CLI's `svg insert-asset` places an asset the same
// way (docs/spec/ai.md, Outside agents, Library SVG assets).
import type { LibraryApply, LibraryInsertItem } from '@gladoffice/platform'
import { readSvgFile } from '../io/svg-file'
import { createGroup } from '../model/factories'
import { NestedTooDeepError, nestsTooDeep } from '../model/levels'
import type { NodeId, Project, SceneNode } from '../model/types'
import { AddSnapshotCommand, cloneSnapshot } from './editor-actions'
import { sourceOf } from './brought-content'
import type { ClipboardSnapshot, Editor } from './editor.svelte'

/** an inserted asset is at most this share of the artboard, so it fits on it */
const FIT = 0.8

/** Inserts an asset's file (SVG text) as one group; returns the group's id. */
export function insertAsset(editor: Editor, file: { name: string; bytes: Uint8Array }): NodeId {
  const cloned = assetSnapshot(editor.document.project, file)
  const command = AddSnapshotCommand(cloned)
  command.label = 'Insert asset'
  editor.document.execute(command)
  editor.selection.select(cloned.roots)
  return cloned.roots[0]!
}

/** `target` with an asset's file added as `insertAsset` adds it, and the new group's id. */
export function withAsset(
  target: Project,
  file: { name: string; bytes: Uint8Array },
): { project: Project; id: NodeId } {
  const cloned = assetSnapshot(target, file)
  return { project: AddSnapshotCommand(cloned).apply(target), id: cloned.roots[0]! }
}

/** An asset's file as one group with fresh ids, centred on `target`'s artboard. */
function assetSnapshot(
  target: Project,
  file: { name: string; bytes: Uint8Array },
): ClipboardSnapshot {
  const name = file.name.replace(/\.svg$/i, '') || 'Asset'
  const asset = readSvgFile(new TextDecoder().decode(file.bytes), file.name).project
  // the asset's shapes, without its bones (a drawing's own rig is not merged)
  const nodes: Record<NodeId, SceneNode> = structuredClone(asset.nodes)
  for (const node of Object.values(nodes)) delete node.boneId
  const scale = Math.min(
    1,
    (FIT * target.width) / asset.width,
    (FIT * target.height) / asset.height,
  )
  const group = createGroup({
    id: crypto.randomUUID(),
    name,
    children: asset.rootIds,
    transform: {
      x: target.width / 2 - asset.width / 2,
      y: target.height / 2 - asset.height / 2,
      rotation: 0,
      scaleX: scale,
      scaleY: scale,
      anchorX: asset.width / 2,
      anchorY: asset.height / 2,
    },
  })
  const grouped = { ...asset, nodes: { ...nodes, [group.id]: group }, rootIds: [group.id] }
  if (nestsTooDeep(grouped)) throw new NestedTooDeepError()
  // fresh ids, so an asset inserted twice or sharing an id with the drawing stays apart
  return cloneSnapshot(
    {
      roots: [group.id],
      nodes: grouped.nodes,
      parents: { [group.id]: null },
      source: sourceOf(asset, Object.values(nodes)),
    },
    0,
    '',
  )
}

/**
 * An item the shell's library sends this tab (the Assets button, or its mode dropdown's Insert
 * into this drawing; docs/spec/libraries.md, 3 and 5): for an SVG asset, the step that inserts
 * it, which the shell runs while the file is writable; any other library's item is not this
 * editor's. An asset the drawing cannot read throws before anything changes: the shell then
 * opens it as a new file and says so.
 */
export function insertLibraryItem(editor: Editor, item: LibraryInsertItem): LibraryApply | false {
  if (item.library !== 'svg-assets') return false
  return () => {
    insertAsset(editor, item.file)
    return true
  }
}
