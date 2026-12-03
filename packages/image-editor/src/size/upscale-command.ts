// SPDX-License-Identifier: Apache-2.0
// Smart Upscale & Enhance… in the Image menu and the Crop flyout (docs/spec/image-editor.md,
// Smart Upscale & Enhance), loaded on first use: what is under way is applied first, the
// notice paints while the dialog loads, and the dialog (@gladoffice/cutout) shows the preview
// and the estimate. Apply closes it and the job runs in the background while the person keeps
// working: the notice shows its progress and Cancel (Escape leaves it running), the tab asks
// before closing, choosing the row again joins it, and closing the editor stops it. The result
// waits until no edit is under way and goes into the picture as it then is (./upscale.ts).
import { modalAnswer } from '../editor/context'
import { jobTexts, upscale } from '@gladoffice/cutout/upscale'
import type { UpscaleResult } from '@gladoffice/cutout/upscale-dialog'
import { isPlatformCancellation } from '@gladoffice/platform'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { MAX_SIDE } from '../doc'
import { editing } from '../editor/commands'
import { held } from '../editor/pointer'
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'
import type { Layer } from '../pixels'
import { placeUpscale, type UpscaleBefore } from './upscale'

/** a background job's Cancel: the notice's, never Escape's (keys.ts, `escape`) */
type JobControl = AbortController & { keep: true }

/** Queue the finished result. Only an interactive gesture or open dialog defers
 * placement to a later turn, so its owner can finish it without blocking the queue. */
async function placeWhenIdle(ed: EditorState, signal: AbortSignal, place: () => Promise<void>) {
  for (;;) {
    signal.throwIfAborted()
    const placed = await untilAborted(
      ed.enqueue(
        () => {
          if (held(ed) || editing(ed) || ed.dialog) return false
          return place().then(() => true)
        },
        { press: false, finish: false, signal },
      ),
      signal,
    )
    if (placed) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/**
 * `layer`: the stack's layer active when the row was chosen (never its mask when the mask is
 * the paint target), whatever is chosen while this code loads
 */
export async function upscalePicture(ed: EditorState, layer: Layer) {
  const { doc } = ed
  if (!doc.layers.includes(layer) || layer.kind || doc.lockedLayer(layer)) return
  const code = ed.code
  const before = {
    width: doc.width,
    height: doc.height,
    data: new Uint8ClampedArray(layer.pixels.data),
    // a text or shape edit that leaves the same pixels changes its source
    source: layer.text ?? layer.shape,
  }
  // the dialog loads: the notice shows at once, and its Cancel and Escape stop the loading
  ed.notice = lateText(code, 'upscaling')
  const loading = ed.cancellable()
  let chosen: UpscaleResult | null
  // while it loads and is open, the editor is busy: no key, paste, drop or press edits the
  // picture behind it (the dialog takes its own keys)
  ed.hold('upscale-dialog')
  try {
    const [{ openUpscale }] = await untilAborted(
      Promise.all([import('@gladoffice/cutout/upscale-dialog'), nextPaint()]),
      loading,
    )
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
    // the dialog reads the copy, never changes it
    chosen = await modalAnswer(ed, (signal) =>
      openUpscale({
        pixels: before,
        lang: ed.host.lang,
        maxSide: MAX_SIDE,
        target: ed.root,
        signal,
      }),
    )
  } catch {
    // cancelled while the dialog loaded, or its code could not load: nothing changes
    return
  } finally {
    ed.release('upscale-dialog')
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
  }
  if (chosen) void runInBackground(ed, layer, before, chosen.scale, chosen.estimateMs)
}

/** the job after Apply, while the person keeps working; never an unhandled rejection */
async function runInBackground(
  ed: EditorState,
  layer: Layer,
  before: UpscaleBefore,
  scale: 1 | 2 | 4,
  estimateMs: number,
) {
  const code = ed.code
  // the row joins the job from now on
  ed.showUpscale = () => {}
  const texts = await jobTexts(code).catch(() => null)
  if (!texts || ed.lifetime.signal.aborted) return void (ed.showUpscale = null)
  const control = Object.assign(new AbortController(), { keep: true as const }) satisfies JobControl
  const closed = () => control.abort()
  ed.lifetime.signal.addEventListener('abort', closed, { once: true })
  const started = performance.now()
  const total = { done: 0, tiles: 0 }
  // the notice and its Cancel are the job's while no other long action uses them
  const show = () => {
    if (ed.busy || control.signal.aborted) return
    const { done, tiles } = total
    const elapsed = performance.now() - started
    const left = done ? (elapsed / done) * (tiles - done) : estimateMs - elapsed
    ed.longJob = control
    // before the first tiles (the model loading): the plain notice
    ed.notice = tiles ? texts.progress(done, tiles, Math.max(0, left)) : lateText(code, 'upscaling')
  }
  ed.showUpscale = show
  ed.host.onBusy?.(texts.closeStops)
  show()
  try {
    // the channel sends a copy of `before`, which stays as it is for the comparison
    const result = await upscale(before, scale, {
      onTiles: (done, tiles) => {
        Object.assign(total, { done, tiles })
        show()
      },
      signal: control.signal,
    })
    await placeWhenIdle(ed, control.signal, async () => {
      // A detached editor cannot receive the result.
      if (!ed.root?.isConnected) control.abort()
      control.signal.throwIfAborted()
      const label = lateText(code, scale === 1 ? 'enhance' : 'upscale')
      // the editor is held while the result goes in
      ed.hold('upscale')
      let placed: 'replaced' | 'added'
      try {
        placed = await placeUpscale(ed.doc, layer, before, scale, result, label)
      } finally {
        ed.release('upscale')
      }
      if (placed === 'added') {
        // why the result did not go into the layer; the line is free again after a while
        const why = lateText(code, 'upscaleAsNewLayer')
        if (ed.longJob === control) ed.longJob = null
        ed.notice = why
        setTimeout(() => {
          if (ed.notice === why) ed.notice = ''
        }, 8000)
      }
    })
  } catch (error) {
    if (!isPlatformCancellation(error) && ed.root?.isConnected) {
      ed.notice = texts.failed(error)
      ed.longJob = null
      // the failure stays a while, then the line is free again
      const shown = ed.notice
      setTimeout(() => {
        if (ed.notice === shown) ed.notice = ''
      }, 8000)
      return
    }
  } finally {
    ed.lifetime.signal.removeEventListener('abort', closed)
    ed.showUpscale = null
    ed.host.onBusy?.(null)
    if (ed.longJob === control) {
      ed.longJob = null
      ed.notice = ''
    }
  }
}
