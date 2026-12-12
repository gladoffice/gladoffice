// SPDX-License-Identifier: Apache-2.0
// Filter › Colorize…, loaded on first use with Smart Upscale & Enhance's chunk
// (docs/spec/image-editor.md, Colorize): what is under way is applied first, the notice paints
// while the dialog loads, the dialog runs the model once on the whole layer, and Apply colours
// the layer in the models worker (seconds on a large layer, the notice shown and the editor
// held), inside the selection taken when the row was chosen, in one undo step.
import { colorizeMerge } from '@gladoffice/cutout/colorize'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { bounds, masked } from '../adjust/maths'
import { modalAnswer } from '../editor/modal-answer'
import type { EditorState } from '../editor/state.svelte'
import type { Key } from '../i18n'
import { lateText } from '../late/strings.svelte'
import type { Layer } from '../pixels'

/** `layer`: the stack's layer active when the row was chosen, never its mask */
export async function colorizePicture(ed: EditorState, layer: Layer) {
  const { doc } = ed
  if (!doc.layers.includes(layer) || layer.kind || doc.lockedLayer(layer)) return
  const code = ed.code
  const selection = doc.selection
  ed.notice = lateText(code, 'colorizing')
  const loading = ed.cancellable()
  // from the row to the edit nothing else changes the picture: the dialog and the merge read
  // the layer's own pixels
  ed.hold('colorize')
  let merging: AbortSignal | undefined
  try {
    const [dialogs] = await untilAborted(
      Promise.all([import('@gladoffice/cutout/upscale-dialog'), nextPaint()]),
      loading,
    )
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
    const before = layer.pixels
    const chosen = await modalAnswer(ed, (signal) =>
      dialogs.openColorize({ pixels: before, lang: ed.host.lang, target: ed.root, signal }),
    )
    if (!chosen || !doc.layers.includes(layer) || doc.lockedLayer(layer)) return
    ed.notice = lateText(code, 'colorizing')
    merging = ed.cancellable()
    const after = {
      ...before,
      data: await colorizeMerge(before, chosen.ab, chosen.strength / 100, merging),
    }
    if (selection) masked(before, after, selection)
    const box = selection ? bounds(selection, doc.width, doc.height) : [0, 0, doc.width, doc.height]
    if (box)
      doc.edit(lateText(code, 'colorize') as Key, (p) => p.data.set(after.data), layer, [...box])
  } catch {
    // cancelled, or its code or the worker failed: nothing changes
  } finally {
    ed.release('colorize')
    // a background job's notice and Cancel come back with its next progress
    if (ed.longJob?.signal === loading || ed.longJob?.signal === merging) ed.longJob = null
    ed.notice = ''
  }
}
