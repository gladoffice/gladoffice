// SPDX-License-Identifier: Apache-2.0
// The tiled models' commands, loaded on first use (docs/spec/image-editor.md, Smart Upscale &
// Enhance and Smart Denoise): Smart Upscale & Enhance… in the Image menu and the Crop flyout,
// Smart Denoise… in the Filter menu. What is under way is applied first, the notice paints
// while the dialog loads, and the dialog (@gladoffice/cutout) shows the preview and the
// estimate. Apply closes it and the job runs in the background while the person keeps
// working: the notice shows its progress and Cancel (Escape leaves it running), the tab asks
// before closing, choosing the row again joins it, and closing the editor stops it. The result
// waits until no edit is under way and goes into the picture as it then is (./upscale.ts).
import { modalAnswer } from '../editor/modal-answer'
import { denoise, jobTexts, upscale } from '@gladoffice/cutout/upscale'
import { isPlatformCancellation } from '@gladoffice/platform'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { MAX_AREA, MAX_SIDE } from '../doc'
import { editing } from '../editor/commands'
import { held } from '../editor/pointer'
import type { EditorState, SmartKind } from '../editor/state.svelte'
import { lateText, type LateKey } from '../late/strings.svelte'
import type { Layer, Pixels } from '../pixels'
import { denoiseMix, placeUpscale, type UpscaleBefore } from './upscale'

/** a background job's Cancel: the notice's, never Escape's (keys.ts, `escape`) */
type JobControl = AbortController & { keep: true }

/** what the dialog chose: the scale (Denoise's is 1), Keep grain (Upscale's is 0) and the estimate */
interface Choice {
  scale: 1 | 2 | 4
  keepGrain: number
  estimateMs: number
}

/** each kind's notice while its code loads, and its notice when the result became a new layer */
const WORDS: Record<SmartKind, { loading: LateKey; asNewLayer: LateKey }> = {
  upscale: { loading: 'upscaling', asNewLayer: 'upscaleAsNewLayer' },
  denoise: { loading: 'denoising', asNewLayer: 'denoiseAsNewLayer' },
}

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

/** the dialog of `kind` on `pixels`; resolves with the choice, or null */
async function ask(
  ed: EditorState,
  kind: SmartKind,
  pixels: Pixels,
  signal: AbortSignal,
): Promise<Choice | null> {
  const [dialogs] = await untilAborted(
    Promise.all([import('@gladoffice/cutout/upscale-dialog'), nextPaint()]),
    signal,
  )
  if (ed.longJob?.signal === signal) ed.longJob = null
  ed.notice = ''
  const common = { pixels, lang: ed.host.lang, target: ed.root }
  // the dialog reads the copy, never changes it
  return kind === 'denoise'
    ? modalAnswer(ed, (signal) => dialogs.openDenoise({ ...common, signal })).then(
        (r) => r && { scale: 1, keepGrain: r.keepGrain, estimateMs: r.estimateMs },
      )
    : modalAnswer(ed, (signal) =>
        dialogs.openUpscale({ ...common, maxSide: MAX_SIDE, maxArea: MAX_AREA, signal }),
      ).then((r) => r && { ...r, keepGrain: 0 })
}

/**
 * `layer`: the stack's layer active when the row was chosen (never its mask when the mask is
 * the paint target), whatever is chosen while this code loads; Denoise keeps to the selection
 * of that moment
 */
export async function smartPicture(ed: EditorState, layer: Layer, kind: SmartKind) {
  // a job started while this command waited in the queue (two rows chosen in the load window)
  if (ed.smartRunning) return ed.smartRunning()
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
  const selection = kind === 'denoise' ? doc.selection : null
  // the dialog loads: the notice shows at once, and its Cancel and Escape stop the loading
  ed.notice = lateText(code, WORDS[kind].loading)
  const loading = ed.cancellable()
  let chosen: Choice | null
  // while it loads and is open, the editor is busy: no key, paste, drop or press edits the
  // picture behind it (the dialog takes its own keys)
  ed.hold(`${kind}-dialog`)
  try {
    chosen = await ask(ed, kind, before, loading)
  } catch {
    // cancelled while the dialog loaded, or its code could not load: nothing changes
    return
  } finally {
    ed.release(`${kind}-dialog`)
    if (ed.longJob?.signal === loading) ed.longJob = null
    ed.notice = ''
  }
  if (chosen) void runInBackground(ed, kind, layer, before, chosen, selection)
}

/** the job after Apply, while the person keeps working; never an unhandled rejection */
async function runInBackground(
  ed: EditorState,
  kind: SmartKind,
  layer: Layer,
  before: UpscaleBefore,
  { scale, keepGrain, estimateMs }: Choice,
  selection: Uint8Array | null,
) {
  const code = ed.code
  // either row joins the job from now on: one job at a time, as the notice has one Cancel
  ed.smartRunning = () => {}
  const texts = await jobTexts(code, kind).catch(() => null)
  if (!texts || ed.lifetime.signal.aborted) return void (ed.smartRunning = null)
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
    ed.notice = tiles
      ? texts.progress(done, tiles, Math.max(0, left))
      : lateText(code, WORDS[kind].loading)
  }
  ed.smartRunning = show
  ed.host.onBusy?.(texts.closeStops)
  show()
  try {
    const options = {
      onTiles: (done: number, tiles: number) => {
        Object.assign(total, { done, tiles })
        show()
      },
      signal: control.signal,
    }
    // the channel sends a copy of `before`, which stays as it is for the comparison
    const result =
      kind === 'denoise'
        ? denoiseMix(before, await denoise(before, options), keepGrain, selection)
        : await upscale(before, scale, options)
    await placeWhenIdle(ed, control.signal, async () => {
      // A detached editor cannot receive the result.
      if (!ed.root?.isConnected) control.abort()
      control.signal.throwIfAborted()
      const label = lateText(
        code,
        kind === 'denoise' ? 'smartDenoise' : scale === 1 ? 'enhance' : 'upscale',
      )
      // the editor is held while the result goes in
      ed.hold(kind)
      let placed: 'replaced' | 'added'
      try {
        placed = await placeUpscale(ed.doc, layer, before, scale, result, label)
      } finally {
        ed.release(kind)
      }
      if (placed === 'added') {
        // why the result did not go into the layer; the line is free again after a while
        const why = lateText(code, WORDS[kind].asNewLayer)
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
    // the one job ended, whatever dialog is open: the tab no longer asks
    ed.smartRunning = null
    ed.host.onBusy?.(null)
    if (ed.longJob === control) {
      ed.longJob = null
      ed.notice = ''
    }
  }
}
