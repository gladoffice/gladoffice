// SPDX-License-Identifier: Apache-2.0
// Opens the Trace image dialog over the editor and, on Trace, inserts the result as one
// undo step (docs/spec/svg-editor.md, Trace image).
import type { TraceResult } from '@gladoffice/trace-wasm'
import { mount, unmount } from 'svelte'
import type { NodeId, Project } from '../model/types'
import type { Command } from '../store/commands'
import type { Editor } from '../store/editor.svelte'
import { insertTrace, type InsertOptions } from './insert'
import TraceDialog from './TraceDialog.svelte'

/** the picture's bytes: its data or blob URL, else drawn from the image the canvas shows */
async function pictureOf(href: string): Promise<Blob> {
  if (/^(data|blob):/i.test(href)) return (await fetch(href)).blob()
  const img = new Image()
  img.src = href
  await img.decode()
  const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight)
  canvas.getContext('2d')!.drawImage(img, 0, 0)
  return canvas.convertToBlob()
}

export function commitTrace(
  editor: Editor,
  imageId: NodeId,
  result: TraceResult,
  options: InsertOptions,
): NodeId | null {
  const before = editor.document.project
  const inserted = insertTrace(before, imageId, result, options)
  if (!inserted) return null
  const after: Project = inserted.project
  const command: Command = {
    label: 'Trace image',
    apply: (project) => (project === before ? after : project),
    invert: (preApplyProject) => preApplyProject,
  }
  editor.document.execute(command)
  if (editor.document.project !== after) return null
  editor.selection.select([inserted.groupId])
  return inserted.groupId
}

export async function openTraceDialog(editor: Editor, imageId: NodeId): Promise<void> {
  const image = editor.document.project.nodes[imageId]
  if (image?.type !== 'image') return
  const picture = await pictureOf(image.href)
  const target = document.body
  const dialog = mount(TraceDialog, {
    target,
    props: {
      picture,
      lang: editor.locale,
      onClose(result: TraceResult | null, options?: InsertOptions) {
        unmount(dialog)
        if (result && options) commitTrace(editor, imageId, result, options)
      },
    },
  })
}
