// SPDX-License-Identifier: Apache-2.0
// The picture editor's longer actions: Patch and Content-aware fill, the Image menu, new
// layers, cut, copy and paste, and a dropped picture (docs/spec/image-editor.md, Code layout).
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { isPlatformCancellation } from '@gladoffice/platform'
import { noteCopy, pasteBox, pictureIn, placeAt, readClipboardPicture, selectedPixels, writePicture } from '../clipboard'
import { blank, fitInto, type Pixels } from '../pixels'
import { bounds, clearSelected } from '../selection'
import type { Turn } from '../size/turn'
import { contentBox } from '../transform'
import { reveal } from '../view'
import { draw } from './canvas'
import { finishPending } from './commands'
import type { EditorState } from './state.svelte'
import { commitText } from './text.svelte'

/** Patch: the selection takes the texture under the dragged outline, blended at its edge */
export async function finishPatch(ed: EditorState) {
  const { doc } = ed
  const drag = ed.patchDrag
  const mask = doc.selection
  ed.patchDrag = null
  if (ed.busy || !drag || !mask || Math.hypot(drag.d[0], drag.d[1]) < 1) return draw(ed)
  const box = bounds(mask, doc.width, doc.height)
  if (!box || doc.lockedLayer()) return draw(ed)
  ed.busy = true
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the blend's module loads and the work starts
    const [{ patchSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const edit = doc.begin('patch')
    edit.touch(...box)
    await patchSelection(doc.layer.pixels, mask, drag.d[0], drag.d[1], undefined, (share) => {
      ed.notice = ed.t('patchingShare', { percent: ed.percent(share) })
    }, signal)
    // a cancelled patch records no step and leaves the layer as it was
    doc.commit(edit)
    ed.notice = ''
  } catch (error) {
    ed.notice = isPlatformCancellation(error) ? '' : ed.t('patchFailed')
  } finally {
    ed.busy = false
    ed.longJob = null
    draw(ed)
  }
}

/** Content-aware fill: the selection (or `mask`) filled from the rest of the picture (PatchMatch) */
export async function contentAwareFill(ed: EditorState, mask = ed.doc.selection) {
  const { doc } = ed
  // one long action at a time: the keys that would start another do nothing
  if (ed.busy) return
  const box = mask && bounds(mask, doc.width, doc.height)
  if (!mask || !box || doc.lockedLayer()) return
  ed.busy = true
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the fill's module loads and the work starts
    const [{ fillSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const edit = doc.begin('contentAwareFill')
    edit.touch(...box)
    await fillSelection(doc.layer.pixels, mask, undefined, undefined, (share) => {
      ed.notice = ed.t('patchingShare', { percent: ed.percent(share) })
    }, signal)
    // a cancelled fill records no step and leaves the layer as it was
    doc.commit(edit)
    ed.notice = ''
  } catch (error) {
    ed.notice = isPlatformCancellation(error) ? '' : ed.t('patchFailed')
  } finally {
    ed.busy = false
    if (ed.longJob?.signal === signal) ed.longJob = null
    draw(ed)
  }
}

/** Rotate and flip the image (Image menu): what is under way is applied first, as Enter would */
export async function turnImage(ed: EditorState, turn: Turn) {
  if (ed.text) await commitText(ed)
  finishPending(ed)
  ed.busy = true
  try {
    await nextPaint()
    ;(await import('../size/turn')).turnImage(ed.doc, turn)
  } finally {
    ed.busy = false
  }
}

/** Fit canvas to content (Image menu), after what is under way is applied */
export async function fitCanvas(ed: EditorState) {
  if (ed.text) await commitText(ed)
  finishPending(ed)
  ed.busy = true
  try {
    await nextPaint()
    ;(await import('../size/fit')).fitCanvas(ed.doc)
  } finally {
    ed.busy = false
  }
}

/** the cut-out dialog on the active layer; the notice shows (painted) while the layer is
 * prepared and while the result is applied, the dialog its own progress in between */
export async function removeBackground(ed: EditorState) {
  const { doc } = ed
  ed.busy = true
  ed.notice = ed.t('removingBackground')
  // the notice's Cancel and Escape: nothing opens or changes after it
  let signal = ed.cancellable()
  try {
    await nextPaint()
    signal.throwIfAborted()
    const layer = doc.layer
    const c = document.createElement('canvas')
    c.width = doc.width
    c.height = doc.height
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(layer.pixels.data), doc.width, doc.height), 0, 0)
    // the encoding cannot be stopped: its answer is dropped
    const blob = await untilAborted(new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png')), signal)
    if (!blob) return
    const { openRemoveBackground } = await untilAborted(import('@gladoffice/cutout'), signal)
    // the dialog has its own Cancel
    ed.notice = ''
    ed.longJob = null
    const result = await openRemoveBackground({ src: blob, lang: ed.host.lang, target: ed.root })
    if (!result) return
    ed.notice = ed.t('removingBackground')
    signal = ed.cancellable()
    const [{ applyAlpha }] = await untilAborted(Promise.all([import('../cutout'), nextPaint()]), signal)
    doc.edit('removeBackground', (p) => applyAlpha(p, result.pixels), layer)
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
  } finally {
    ed.notice = ''
    ed.busy = false
    ed.longJob = null
  }
}

export async function addPicture(ed: EditorState) {
  const picture = await ed.host.openPicture?.()
  if (!picture) return
  ed.doc.addLayer(fitInto(picture, ed.doc.width, ed.doc.height), ed.t('layerName', { n: ed.doc.layers.length + 1 }), 'addPicture')
}
export const newLayer = (ed: EditorState) => ed.doc.addLayer(blank(ed.doc.width, ed.doc.height), ed.t('layerName', { n: ed.doc.layers.length + 1 }))

// ---- Cut, copy and paste (docs/spec/image-editor.md) ----
/**
 * The picture as a new layer, one step: a copy of this editor's where it was copied from (or
 * centred on another picture's canvas when it does not fit there), any other picture centred
 * on the selection's bounds or the canvas; the view then shows it (Where it lands, After a paste)
 */
async function pastePicture(ed: EditorState, blob: Blob, inPlace = false) {
  const { doc } = ed
  const { decode } = await import('../codec')
  let picture: Pixels
  try {
    picture = (await decode(blob)).pixels
  } catch {
    ed.notice = ed.t('cannotOpen')
    return
  }
  const box = pasteBox(doc, picture.width, picture.height, inPlace) ?? (doc.selection && bounds(doc.selection, doc.width, doc.height))
  const layer = doc.addLayer(placeAt(picture, doc.width, doc.height, box), ed.t('layerName', { n: doc.layers.length + 1 }), 'paste')
  const shown = contentBox(layer.pixels)
  if (shown && ed.vw && ed.vh) ed.view = reveal(ed.view, shown, ed.vw, ed.vh)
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
