// SPDX-License-Identifier: Apache-2.0
// The Assets button (docs/spec/svg-editor.md, SVG assets): an SVG asset picked in the
// shell's picker joins the drawing as one group of editable shapes, read as an opened
// file is, centred on the artboard and selected, in one undo step.
import type { LibraryInsertItem } from '@gladoffice/platform'
import { msg } from '../i18n'
import { readSvgFile } from '../io/svg-file'
import { createGroup } from '../model/factories'
import type { NodeId, SceneNode } from '../model/types'
import { AddSnapshotCommand, cloneSnapshot } from './editor-actions'
import type { Editor } from './editor.svelte'

/** an inserted asset is at most this share of the artboard, so it fits on it */
const FIT = 0.8

/** Inserts an asset's file (SVG text) as one group; returns the group's id. */
export function insertAsset(editor: Editor, file: { name: string; bytes: Uint8Array }): NodeId {
  const name = file.name.replace(/\.svg$/i, '') || 'Asset'
  const asset = readSvgFile(new TextDecoder().decode(file.bytes), file.name).project
  const target = editor.document.project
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
  // fresh ids, so an asset inserted twice or sharing an id with the drawing stays apart
  const cloned = cloneSnapshot(
    { roots: [group.id], nodes: { ...nodes, [group.id]: group }, parents: { [group.id]: null } },
    0,
    '',
  )
  const command = AddSnapshotCommand(cloned)
  command.label = 'Insert asset'
  editor.document.execute(command)
  editor.selection.select(cloned.roots)
  return cloned.roots[0]!
}

/**
 * An item the shell's library sends this tab (its mode dropdown's Insert into this drawing;
 * docs/spec/libraries.md, 3 and 5): an SVG asset is inserted as the Assets button inserts it;
 * any other library's item is not this editor's.
 */
export function insertLibraryItem(editor: Editor, item: LibraryInsertItem): boolean {
  if (item.library !== 'svg-assets') return false
  try {
    insertAsset(editor, item.file)
    return true
  } catch {
    // an asset the drawing cannot read: the shell opens it as a new file and says so
    return false
  }
}

/** The Assets button: the shell's picker in insert mode, then the picked asset inserted. */
export async function insertAssetFromPicker(editor: Editor): Promise<void> {
  if (!editor.host.pickAsset) return
  try {
    const file = await editor.host.pickAsset()
    if (file) insertAsset(editor, file)
  } catch {
    editor.showToast(msg('toast.insertAssetFailed'), 'error')
  }
}
