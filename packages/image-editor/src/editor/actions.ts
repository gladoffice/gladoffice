// SPDX-License-Identifier: Apache-2.0
// The image editor's actions: the calls of the long ones (src/editor/long-actions.ts, loaded on
// first use), new layers, cut, copy and paste, and a dropped picture (docs/spec/image-editor.md, Code layout).
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import {
  noteCopy,
  pictureIn,
  readClipboardPicture,
  selectedPixels,
  writePicture,
} from '../clipboard'
import { blank, fitInto } from '../pixels'
import { fillMode } from '../fill-mode'
import { releaseHeld } from './pointer'
import { settle } from './commands'
import { capturePaintTarget } from './lock'
import { bounds, clearSelected } from '../selection'
import type { EditorState } from './state.svelte'

/** Content-aware fill of the selection (or `mask`), loaded on first use (long-actions.ts) */
export function contentAwareFill(
  ed: EditorState,
  outline?: Uint8Array,
  target = capturePaintTarget(ed.ctx),
) {
  if (ed.busy) return
  if (!outline) {
    releaseHeld(ed)
    settle(ed)
  }
  const mask = outline ?? ed.doc.selection
  if (!mask) return
  const smart = fillMode.ai
  return ed.enqueue(
    async () => {
      ed.hold('content-aware-fill')
      try {
        await (await import('./long-actions')).contentAwareFill(ed, target, mask, smart)
      } finally {
        ed.release('content-aware-fill')
      }
    },
    { press: !outline },
  )
}

/** The picker and placement share one turn. */
export const addPicture = (ed: EditorState) =>
  ed.enqueue(async () => {
    const picture = await ed.host.openPicture?.()
    if (!picture) return
    await releaseHeld(ed)
    ed.doc.addLayer(
      fitInto(picture, ed.doc.width, ed.doc.height),
      ed.t('layerName', { n: ed.doc.layers.length + 1 }),
      'addPicture',
    )
  })
export const newLayer = (ed: EditorState) =>
  ed.enqueue(() =>
    ed.doc.addLayer(
      blank(ed.doc.width, ed.doc.height),
      ed.t('layerName', { n: ed.doc.layers.length + 1 }),
    ),
  )

// ---- Cut, copy and paste (docs/spec/image-editor.md) ----
/** the picture as a new layer where it lands, the view then showing it (long-actions.ts, loaded on first use) */
const pastePicture = (ed: EditorState, blob: Blob, inPlace = false) =>
  import('./long-actions').then((m) => m.pastePicture(ed, blob, inPlace))
// ---- a picture dropped on the canvas (docs/spec/image-editor.md, Menus beside File) ----
/** the one picture file of a drop; null when it holds anything else, which the shell opens */
function droppedPicture(ed: EditorState, e: DragEvent): File | null {
  const files = [...(e.dataTransfer?.files ?? [])]
  if (files.length !== 1 || ed.busy || ed.dialog || ed.mode) return null
  const [file] = files as [File]
  return file.type.startsWith('image/') ||
    /\.(heic|heif|tiff?|psd|tga|jxl|dng|cr2|cr3|nef|arw|orf|rw2|raf)$/i.test(file.name)
    ? file
    : null
}
export function onDragOver(e: DragEvent) {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
}
/** as Add picture as layer: centred, scaled down to fit, one undo step (long-actions.ts) */
export function onDrop(ed: EditorState, e: DragEvent) {
  const file = droppedPicture(ed, e)
  if (!file) return
  e.preventDefault()
  return ed.enqueue(() => import('./long-actions').then((m) => m.dropPicture(ed, file)))
}
/**
 * Edit › Paste: the async Clipboard API, its read started inside the user's gesture; what it
 * found is placed, or the notice says why not, with the long actions (long-actions.ts)
 */
export function pasteFromMenu(ed: EditorState, inPlace = false) {
  const found = readClipboardPicture()
  return ed.enqueue(() => import('./long-actions').then((m) => m.pasteFound(ed, found, inPlace)))
}
const clipboardDuring = new Set(['content-aware-fill', 'spot-heal', 'patch', 'filter'])

/** whether a clipboard event is the editor's: visible, no dialog, not in a text field */
function ours(ed: EditorState, e: ClipboardEvent) {
  if (!ed.root || ed.root.closest('[hidden]') || ed.dialog || ed.mode) return false
  // The system can deliver Cut or Copy during a foreground pixel worker. Capture the
  // intent for its next turn. Agent batches and the upscale dialog retain exclusive input.
  if (ed.busy) {
    if (e.type === 'paste') return false
    for (const owner of ed.holders) {
      if (!clipboardDuring.has(owner)) return false
    }
  }
  return !isEditableTarget(e.target)
}
/**
 * Copy, and with `cut` clear the copied pixels afterwards (the Delete key's clearing, one
 * step named Cut); nothing is cleared when the write fails. `refused` is what the status
 * bar says then.
 */
function copyPixels(ed: EditorState, cut: boolean, refused: string) {
  releaseHeld(ed)
  const { doc } = ed
  const target = doc.captureTarget()
  const mask = doc.selection
  return ed.enqueue(async () => {
    const layer = target()
    if (!layer) return
    if (layer.kind) {
      ed.notice = ed.t('noPixels')
      return
    }
    const picture = selectedPixels(layer.pixels, mask)
    if (!picture) return
    const box = (mask && bounds(mask, doc.width, doc.height)) || [0, 0, doc.width, doc.height]
    if (!(await writePicture(picture))) return void (ed.notice = refused)
    noteCopy(doc, box)
    if (cut) {
      await releaseHeld(ed)
      doc.edit('cut', (p) => clearSelected(p, mask), layer)
    }
  })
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
  void ed.enqueue(() => pastePicture(ed, file, inPlace))
}
