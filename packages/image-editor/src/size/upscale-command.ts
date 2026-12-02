// SPDX-License-Identifier: Apache-2.0
// AI Upscale & Enhance… in the Image menu and the Crop flyout (docs/spec/image-editor.md,
// AI Upscale & Enhance), loaded on first use: what is under way is applied first, the notice
// paints while the dialog loads, the dialog (@gladoffice/cutout, loaded here) runs the model,
// and its result goes into the picture as one undo step (./upscale.ts).
import { isPlatformCancellation } from '@gladoffice/platform'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { MAX_SIDE } from '../doc'
import { finishPending } from '../editor/commands'
import type { EditorState } from '../editor/state.svelte'
import { commitText } from '../editor/text.svelte'
import { lateText } from '../late/strings.svelte'
import { applyUpscale } from './upscale'

/** the dialog on the active pixel layer (the rows are off on a group or an adjustment layer and while something long runs) */
export async function upscalePicture(ed: EditorState): Promise<void> {
  if (ed.busy || ed.doc.layer.kind) return
  if (ed.text) await commitText(ed)
  finishPending(ed)
  const { doc } = ed
  const layer = doc.layer
  if (layer.kind || doc.lockedLayer()) return
  const working = () => lateText(ed.code, 'upscaling')
  ed.busy = true
  ed.notice = working()
  // the notice's Cancel and Escape: nothing opens or changes after it
  let signal = ed.cancellable()
  try {
    const [{ openUpscale }] = await untilAborted(
      Promise.all([import('@gladoffice/cutout/upscale-dialog'), nextPaint()]),
      signal,
    )
    // the dialog has its own progress and Cancel
    ed.notice = ''
    ed.longJob = null
    const result = await openUpscale({
      pixels: {
        width: doc.width,
        height: doc.height,
        data: new Uint8ClampedArray(layer.pixels.data),
      },
      lang: ed.host.lang,
      maxSide: MAX_SIDE,
      target: ed.root,
    })
    if (!result) return
    ed.notice = working()
    signal = ed.cancellable()
    await untilAborted(nextPaint(), signal)
    applyUpscale(
      doc,
      layer,
      result.scale,
      result.pixels,
      lateText(ed.code, result.scale === 1 ? 'enhance' : 'upscale'),
    )
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
  } finally {
    ed.notice = ''
    ed.busy = false
    ed.longJob = null
  }
}
