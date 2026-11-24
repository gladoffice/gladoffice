// SPDX-License-Identifier: Apache-2.0
// The image editor's actions: the calls of the long ones (src/editor/long-actions.ts, loaded on
// first use), new layers, cut, copy and paste, and a dropped picture (docs/spec/image-editor.md, Code layout).
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { noteCopy, pictureIn, readClipboardPicture, selectedPixels, writePicture } from '../clipboard'
import { blank, fitInto, type Pixels } from '../pixels'
import { bounds, clearSelected } from '../selection'
import { finishPending } from './commands'
import type { EditorState } from './state.svelte'
import { commitText } from './text.svelte'

/** Patch, at the drag's release: the drag is taken at once, the work loads on first use (long-actions.ts) */
export function finishPatch(ed: EditorState) {
  const drag = ed.patchDrag
  ed.patchDrag = null
  return import('./long-actions').then((m) => m.finishPatch(ed, drag))
}
/** Content-aware fill of the selection (or `mask`), loaded on first use (long-actions.ts) */
export const contentAwareFill = (ed: EditorState, mask = ed.doc.selection) =>
  import('./long-actions').then((m) => m.contentAwareFill(ed, mask))

export async function addPicture(ed: EditorState) {
  const picture = await ed.host.openPicture?.()
  if (!picture) return
  ed.doc.addLayer(fitInto(picture, ed.doc.width, ed.doc.height), ed.t('layerName', { n: ed.doc.layers.length + 1 }), 'addPicture')
}
export const newLayer = (ed: EditorState) => ed.doc.addLayer(blank(ed.doc.width, ed.doc.height), ed.t('layerName', { n: ed.doc.layers.length + 1 }))

// ---- Cut, copy and paste (docs/spec/image-editor.md) ----
/** the picture as a new layer where it lands, the view then showing it (src/paste.ts, loaded on the first paste) */
async function pastePicture(ed: EditorState, blob: Blob, inPlace = false) {
  const { pastePicture: paste } = await import('../paste')
  const view = await paste(ed.doc, blob, ed.t('layerName', { n: ed.doc.layers.length + 1 }), ed.view, ed.vw, ed.vh, inPlace)
  if (view) ed.view = view
  else ed.notice = ed.t('cannotOpen')
}
// ---- a picture dropped on the canvas (docs/spec/image-editor.md, Menus beside File) ----
/** the one picture file of a drop; null when it holds anything else, which the shell opens */
function droppedPicture(ed: EditorState, e: DragEvent): File | null {
  const files = [...(e.dataTransfer?.files ?? [])]
  if (files.length !== 1 || ed.busy || ed.dialog || ed.mode) return null
  const [file] = files as [File]
  return file.type.startsWith('image/') || /\.(heic|heif|tiff?|psd|tga|jxl|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i.test(file.name) ? file : null
}
export function onDragOver(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
}
/** as Add picture as layer: centred, scaled down to fit, one undo step */
export async function onDrop(ed: EditorState, e: DragEvent) {
  const { doc } = ed
  const file = droppedPicture(ed, e)
  if (!file) return
  e.preventDefault()
  if (ed.text) await commitText(ed)
  finishPending(ed)
  const { decode } = await import('../codec')
  let picture: Pixels
  try {
    picture = (await decode(file)).pixels
  } catch {
    ed.notice = ed.t('cannotOpen')
    return
  }
  doc.addLayer(fitInto(picture, doc.width, doc.height), ed.t('layerName', { n: doc.layers.length + 1 }), 'addPicture')
}
/** Edit › Paste: the async Clipboard API; when refused, Ctrl/⌘+V (whose paste event needs no permission) */
export async function pasteFromMenu(ed: EditorState, inPlace = false) {
  const found = await readClipboardPicture()
  if (found === 'refused') ed.notice = ed.t('pastePressKeys', { keys: ed.keyHint(inPlace ? 'pasteInPlace' : 'paste') })
  else if (found === 'none') ed.notice = ed.t('pasteNoPicture')
  else await pastePicture(ed, found, inPlace)
}
/** whether a clipboard event is the editor's: visible, no dialog, not in a text field */
function ours(ed: EditorState, e: ClipboardEvent) {
  if (!ed.root || ed.root.closest('[hidden]') || ed.dialog || ed.mode) return false
  return !isEditableTarget(e.target)
}
/**
 * Copy, and with `cut` clear the copied pixels afterwards (the Delete key's clearing, one
 * step named Cut); nothing is cleared when the write fails. `refused` is what the status
 * bar says then.
 */
async function copyPixels(ed: EditorState, cut: boolean, refused: string) {
  const { doc } = ed
  if (doc.layer.kind) {
    ed.notice = ed.t('noPixels')
    return
  }
  const picture = selectedPixels(doc.layer.pixels, doc.selection)
  if (!picture) return
  const layer = doc.layer
  const mask = doc.selection
  const box = (mask && bounds(mask, doc.width, doc.height)) || [0, 0, doc.width, doc.height]
  if (!(await writePicture(picture))) return void (ed.notice = refused)
  noteCopy(doc, box)
  if (cut) doc.edit('cut', (p) => clearSelected(p, mask), layer)
}
export const copyFromMenu = (ed: EditorState, cut: boolean) =>
  void copyPixels(ed, cut, ed.t('copyPressKeys', { keys: ed.keyHint(cut ? 'cut' : 'copy') }))
/** Ctrl/⌘+C, Ctrl/⌘+X: text selected on the page stays the browser's */
export function onCopy(ed: EditorState, e: ClipboardEvent) {
  const text = window.getSelection()
  if (!ours(ed, e) || (text && !text.isCollapsed)) return
  e.preventDefault()
  e.stopImmediatePropagation()
  void copyPixels(ed, e.type === 'cut', ed.t('copyFailed'))
}
/** Ctrl/⌘+V: a picture on the clipboard; anything else, or a paste into a field, is left alone */
export function onPaste(ed: EditorState, e: ClipboardEvent) {
  if (!ours(ed, e)) return
  const file = pictureIn(e.clipboardData)
  if (!file) return
  e.preventDefault()
  e.stopImmediatePropagation()
  // Ctrl/⌘+Shift+V (its key press noted by editor/keys.ts): Paste in place
  const inPlace = ed.pasteInPlace
  ed.pasteInPlace = false
  void pastePicture(ed, file, inPlace)
}
