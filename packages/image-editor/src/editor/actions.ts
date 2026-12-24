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
import { blank } from '../pixels'
import { loadOnUse } from '../tools/context'
import { fillMode } from '../fill-mode'
import { releaseHeld } from './pointer'
import { commitText } from './text.svelte'
import { captureSelection } from './commands'
import { capturePaintTarget } from './lock'
import { bounds, clearSelected } from '../selection'
import type { EditorState, SmartKind } from './state.svelte'

/**
 * Content-aware fill of the selection, or of the Content-aware fill tool's `outline` (null: an
 * outline round no pixel), loaded on first use (long-actions.ts). Nothing to fill says what to
 * do instead: select an area first, or (the tool) draw around the object.
 */
export function contentAwareFill(
  ed: EditorState,
  outline?: Uint8Array | null,
  target = capturePaintTarget(ed.ctx),
) {
  if (ed.busy) return
  const tool = outline !== undefined
  if (!tool) releaseHeld(ed)
  const mask = tool ? outline : captureSelection(ed)
  if (!mask || !bounds(mask, ed.doc.width, ed.doc.height))
    return void import('./long-actions').then((m) => m.contentAwareFillHint(ed, tool))
  const smart = fillMode.ai
  return ed.enqueue(async () => {
    ed.hold('content-aware-fill')
    try {
      await (await import('./long-actions')).contentAwareFill(ed, target, mask, smart)
    } finally {
      ed.release('content-aware-fill')
    }
  })
}

/** Only a chosen file takes a turn. A native picker opens during the click. */
export async function addPicture(ed: EditorState) {
  const file = await ed.host.openPicture?.()
  if (file && !ed.lifetime.signal.aborted) return placeFile(ed, file)
}

function placeFile(ed: EditorState, file: File) {
  if (ed.text) void commitText(ed)
  const signal = ed.nextPageRequest()
  return ed.enqueue(() => import('./long-actions').then((m) => m.dropPicture(ed, file, signal)))
}

/** Smart Upscale & Enhance… or Smart Denoise…: its dialog, then its job in the background */
export async function smartCommand(ed: EditorState, kind: SmartKind) {
  const shown = ed.smartRunning ?? ed.smartJobs[kind]
  if (shown) return shown()
  const layer = ed.doc.layers[ed.doc.active]
  if (!layer || layer.kind) return
  // Repeated clicks while the first request waits or opens join that request.
  const opening = () => {}
  ed.smartJobs[kind] = opening
  try {
    await ed.enqueue(
      async () => (await (await loadOnUse()).upscaleCommand()).smartPicture(ed, layer, kind),
      { finish: true },
    )
  } finally {
    if (ed.smartJobs[kind] === opening) ed.smartJobs[kind] = null
  }
}
export const smartUpscale = (ed: EditorState) => smartCommand(ed, 'upscale')

/** the editors whose Colorize dialog is loading or open: a second click joins it */
const colorizing = new WeakSet<EditorState>()
/** Filter › Colorize…: its dialog, applied at once on Apply (docs/spec/image-editor.md, Colorize) */
export async function colorize(ed: EditorState) {
  const layer = ed.doc.layers[ed.doc.active]
  if (!layer || layer.kind || colorizing.has(ed)) return
  colorizing.add(ed)
  try {
    await ed.enqueue(
      async () => (await (await loadOnUse()).colorizeCommand()).colorizePicture(ed, layer),
      { finish: true },
    )
  } finally {
    colorizing.delete(ed)
  }
}
export const newLayer = (ed: EditorState) =>
  ed.enqueue(() =>
    ed.doc.addLayer(
      blank(ed.doc.width, ed.doc.height),
      ed.t('layerName', { n: ed.doc.layers.length + 1 }),
    ),
  )

// ---- Cut, copy and paste (docs/spec/image-editor.md) ----
function queuePaste(
  ed: EditorState,
  read: Blob | ReturnType<typeof readClipboardPicture>,
  inPlace: boolean,
) {
  const geometry = ed.doc.geometry
  const selection = captureSelection(ed)
  // Reserve the order now. File/clipboard I/O precedes the turn that decodes and places it.
  const input = Promise.resolve(read)
    .then(async (blob) =>
      typeof blob === 'string' ? blob : { blob, bytes: new Uint8Array(await blob.arrayBuffer()) },
    )
    .catch(() => 'unreadable' as const)
  return ed.enqueue(
    async () =>
      (await import('./long-actions')).pasteFound(ed, await input, inPlace, geometry, selection),
    { ready: input },
  )
}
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
  return placeFile(ed, file)
}
/**
 * Edit › Paste: the async Clipboard API, its read started inside the user's gesture; what it
 * found is placed, or the notice says why not, with the long actions (long-actions.ts)
 */
export function pasteFromMenu(ed: EditorState, inPlace = false) {
  return queuePaste(ed, readClipboardPicture(), inPlace)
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
  // a Select's open list is a field too: its row's cut, copy and paste are not the picture's
  const target = e.target instanceof Element ? e.target : null
  return !isEditableTarget(e.target) && !target?.closest('[role="listbox"]')
}
/**
 * Copy, and with `cut` clear the copied pixels afterwards (the Delete key's clearing, one
 * step named Cut); nothing is cleared when the write fails. `refused` is what the status
 * bar says then.
 */
export function copyPixels(ed: EditorState, cut: boolean, refused: string) {
  releaseHeld(ed)
  const { doc } = ed
  const target = doc.captureTarget()
  const mask = captureSelection(ed)
  // a Move drag held: its live pixels are not in the layer yet; applied where they show first
  if (ed.grab) doc.settle()
  const layer = target()
  if (!layer) return
  if (layer.kind) {
    ed.notice = ed.t('noPixels')
    return
  }
  const picture = selectedPixels(layer.pixels, mask)
  if (!picture) return
  const box = (mask && bounds(mask, doc.width, doc.height)) || [0, 0, doc.width, doc.height]
  const written = writePicture(picture)
  return ed.enqueue(
    async () => {
      if (!(await written)) return void (ed.notice = refused)
      noteCopy(doc, box)
      if (!cut) return
      await releaseHeld(ed)
      const current = target()
      if (current) doc.edit('cut', (p) => clearSelected(p, mask), current)
    },
    { ready: written, finish: cut, press: cut },
  )
}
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
  void queuePaste(ed, file, inPlace)
}
