// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterRead } from './paste-source'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { Node as PmNode } from '@tiptap/pm/model'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { insertImageFromDataUrl } from './image-actions'
import { t } from '../i18n/locale'

/** same formats as Insert > Picture and the clipboard lane */
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  // an SVG picture (docs/spec/docs-insert-ui.md, SVG pictures)
  svg: 'image/svg+xml',
}
const ACCEPTED = new Set(Object.values(IMAGE_MIME))
/** the page's file drop zone takes these (`data-file-drop`, docs/spec/shell.md, File drop zones) */
export const DROPPED_IMAGE_TYPES = [...ACCEPTED].join(' ')

export function droppedImageMime(file: { name: string; type: string }): string | null {
  if (ACCEPTED.has(file.type)) return file.type
  if (file.type) return null
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  return ext ? (IMAGE_MIME[ext] ?? null) : null
}

export function imageFilesFromDataTransfer(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return []
  return [...dt.files].filter((file) => droppedImageMime(file) !== null)
}

/** dragover sees no File objects yet — only the item kinds and types */
export function isImageFileDrag(dt: DataTransfer | null | undefined): boolean {
  if (!dt) return false
  return [...dt.items].some((item) => item.kind === 'file' && ACCEPTED.has(item.type))
}

export function nearestTextSelection(doc: PmNode, pos: number): TextSelection | null {
  const clamped = Math.max(0, Math.min(pos, doc.content.size))
  const sel = TextSelection.near(doc.resolve(clamped))
  return sel instanceof TextSelection ? sel : null
}

export async function insertImageFilesAt(
  editor: Editor,
  files: File[],
  pos: number,
): Promise<number> {
  const sel = nearestTextSelection(editor.state.doc, pos)
  if (!sel) return 0
  editor.view.dispatch(editor.state.tr.setSelection(sel))
  let inserted = 0
  for (const file of files) {
    const mime = droppedImageMime(file)
    if (!mime) continue
    const { value: dataUrl, restore } = await afterRead(editor, readImageDataUrl(file, mime))
    if (!dataUrl) continue
    if (!restore()) break
    if (await insertImageFromDataUrl(editor, dataUrl, t('ribbonPictureLabel', { name: file.name })))
      inserted++
  }
  return inserted
}

export function insertImageFilesAtCoords(
  editor: Editor,
  files: File[],
  coords: { left: number; top: number },
): boolean {
  if (!editor.isEditable || files.length === 0) return false
  const hit = editor.view.posAtCoords(coords)
  if (!hit) return false
  insertImageFilesAt(editor, files, hit.pos).catch((err) => console.error('image drop failed', err))
  return true
}

/** the file as a data URL of `mime`; null when it cannot be read or is empty */
async function readImageDataUrl(file: File, mime: string): Promise<string | null> {
  const payload = (await blobToDataUrl(file).catch(() => null))?.split(',')[1]
  return payload ? `data:${mime};base64,${payload}` : null
}
