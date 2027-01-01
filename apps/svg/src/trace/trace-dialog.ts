// SPDX-License-Identifier: Apache-2.0
// Opens the Trace image dialog over the editor and, on Trace, inserts the result as one
// undo step (docs/spec/svg-editor.md, Trace image).
import { blobOf } from '@gladoffice/platform/base64'
import { QUALITY_EDGE, type TraceResult } from '@gladoffice/trace-wasm'
import { mount, unmount } from 'svelte'
import type { NodeId } from '../model/types'
import { msg } from '../i18n'
import '../i18n/en-late'
import { AgentBatchCommand } from '../store/agent-commands'
import type { Editor } from '../store/editor.svelte'
import { insertTrace, type InsertOptions } from './insert'
import TraceDialog from './TraceDialog.svelte'

// the assistant's trace takes it from here: a chunk of its own would be one request more
export { keepText } from './keep-text'

/**
 * the picture's bytes: its data or blob URL (decoded, not fetched: the app's
 * Content-Security-Policy refuses a data: fetch), else drawn from the image the canvas shows.
 * An SVG is drawn too, at the box's size on screen: the worker's createImageBitmap refuses a
 * vector blob, and an <img> runs none of its scripts.
 */
export async function pictureOf(
  href: string,
  box: { width: number; height: number },
): Promise<Blob> {
  const local = /^(data|blob):/i.test(href) ? await blobOf(href) : null
  if (local && !local.type.startsWith('image/svg+xml')) return local
  const img = new Image()
  img.src = href
  await img.decode()
  let width = img.naturalWidth
  let height = img.naturalHeight
  if (local || !width || !height) {
    const [w, h] = width && height ? [width, height] : [box.width, box.height]
    const edge = Math.min(QUALITY_EDGE.high, Math.max(box.width, box.height) * devicePixelRatio)
    const k = edge / Math.max(w, h)
    width = Math.max(1, Math.round(w * k))
    height = Math.max(1, Math.round(h * k))
  }
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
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
  const after = inserted.project
  editor.document.execute(AgentBatchCommand(before, after, 'Trace image'))
  if (editor.document.project !== after) return null
  editor.selection.select([inserted.groupId])
  return inserted.groupId
}

/** the dialog that is open; a second Trace image… while it is open does nothing */
let openDialog: object | null = null

export async function openTraceDialog(editor: Editor, imageId: NodeId): Promise<void> {
  const image = editor.document.project.nodes[imageId]
  if (image?.type !== 'image' || openDialog) return
  const token = {}
  openDialog = token
  let picture: Blob
  try {
    picture = await pictureOf(image.href, image)
  } catch {
    // a picture from another site the browser will not let a page read (or a broken one)
    openDialog = null
    editor.showToast(msg('trace.unreadable'), 'error')
    return
  }
  const dialog = mount(TraceDialog, {
    target: document.body,
    props: {
      picture,
      lang: editor.locale,
      onClose(result: TraceResult | null, options?: InsertOptions) {
        unmount(dialog)
        if (openDialog === token) openDialog = null
        if (result && options) commitTrace(editor, imageId, result, options)
      },
    },
  })
}
