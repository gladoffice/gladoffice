// SPDX-License-Identifier: Apache-2.0
// The Image and Edit menus' own actions (docs/spec/image-editor.md, Code layout; Budgets):
// rotate and flip the image, Fit canvas to content, Remove background and Edit › Cut and Copy.
// Only the menus' rows (menu-rows.ts) import this module, so it loads with them, never in the
// editor's first open; the cut-out tool's options reach Remove background through those rows.
import { isPlatformCancellation } from '@gladoffice/platform'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import type { Turn } from '../size/turn'
import { copyPixels } from './actions'
import { finishPending } from './commands'
import type { EditorState } from './state.svelte'
import { commitText } from './text.svelte'
import { lateText } from '../late/strings.svelte'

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
  ed.notice = lateText(ed.code, 'removingBackground')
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
    ed.notice = lateText(ed.code, 'removingBackground')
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

export const copyFromMenu = (ed: EditorState, cut: boolean) =>
  void copyPixels(ed, cut, lateText(ed.code, 'copyPressKeys', { keys: ed.keyHint(cut ? 'cut' : 'copy') }))
