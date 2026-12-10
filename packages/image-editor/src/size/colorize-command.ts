// SPDX-License-Identifier: Apache-2.0
// Filter › Colorize…, loaded on first use with Smart Upscale & Enhance's chunk
// (docs/spec/image-editor.md, Colorize): what is under way is applied first, the notice paints
// while the dialog loads, the dialog runs the model once on the whole layer, and Apply colours
// the layer at once (no background job), inside the selection taken when the row was chosen,
// in one undo step.
import { mergeChroma } from '@gladoffice/cutout/colorize'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { bounds, masked } from '../adjust/maths'
import { modalAnswer } from '../editor/context'
import type { EditorState } from '../editor/state.svelte'
import type { Key } from '../i18n'
import { lateText } from '../late/strings.svelte'
import type { Layer } from '../pixels'

/** `layer`: the stack's layer active when the row was chosen, never its mask */
export async function colorizePicture(ed: EditorState, layer: Layer) {
  const { doc } = ed
  if (!doc.layers.includes(layer) || layer.kind || doc.lockedLayer(layer)) return
  const code = ed.code
  // the dialog reads this copy, never changes it
  const before = { ...layer.pixels, data: new Uint8ClampedArray(layer.pixels.data) }
  const selection = doc.selection
  ed.notice = lateText(code, 'colorizing')
  const loading = ed.cancellable()
  // while it loads and is open, the editor is busy: nothing edits the picture behind it
  ed.hold('colorize-dialog')
  let chosen: { strength: number; ab: Float32Array } | null
  try {
    const [dialogs] = await untilAborted(
      Promise.all([import('@gladoffice/cutout/upscale-dialog'), nextPaint()]),
      loading,
    )
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
    chosen = await modalAnswer(ed, (signal) =>
      dialogs.openColorize({ pixels: before, lang: ed.host.lang, target: ed.root, signal }),
    )
  } catch {
    // cancelled while the dialog loaded, or its code could not load: nothing changes
    return
  } finally {
    ed.release('colorize-dialog')
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
  }
  if (!chosen || !doc.layers.includes(layer) || doc.lockedLayer(layer)) return
  const after = {
    ...before,
    data: mergeChroma(before, chosen.ab, chosen.strength / 100),
  }
  if (selection) masked(before, after, selection)
  const box = selection ? bounds(selection, doc.width, doc.height) : [0, 0, doc.width, doc.height]
  if (!box) return
  doc.edit(lateText(code, 'colorize') as Key, (p) => p.data.set(after.data), layer, [...box])
}
