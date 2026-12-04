// SPDX-License-Identifier: Apache-2.0
// The image editor's long actions, loaded on their first use (docs/spec/image-editor.md,
// Budgets): Patch and Content-aware fill, the Image menu's turns and Fit canvas, and Remove
// background, a pasted or dropped picture's new layer and the Move tool's double-click on a
// text; and what every long action, Apply and Save wait for first (`landed`, `quiesce`: Busy).
// The first open keeps only the calls (src/editor/actions.ts, src/editor/pointer.ts).
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { isPlatformCancellation } from '@gladoffice/platform'
import type { Point, Quad } from '../transform'
import { fitInto, type Pixels } from '../pixels'
import { lateText } from '../late/strings.svelte'
import { bounds } from '../selection'
import type { Turn } from '../size/turn'
import { draw } from './canvas'
import { choose, finishPending, selectLayer } from './commands'
import { held, onPointerUp } from './pointer'
import type { EditorState } from './state.svelte'
import { commitText, textClick } from './text.svelte'
import { renderTransform, startTransform } from './transform'

/**
 * What is under way ends and lands (docs/spec/image-editor.md, Busy), in this order, again
 * until nothing is left: with `press`, the press held ends first, as its release would end it,
 * through the tool's own path (a stroke committed as painted so far, a tool's `up`, Move's
 * drag rendered before anything that lands can apply its frame, the press's selection step);
 * then every edit still landing (`pending`: a decode, a text commit waiting for its font) is
 * awaited; then what is open is applied (`finishPending`: a text box, the Move frame, a mode);
 * and with `holders`, no other long action holds the editor. Apply, Save and a long action's
 * start (`quiesce`) read the picture after it. `signal` stops the wait (a release already
 * started goes on, tracked).
 */
export async function landed(
  ed: EditorState,
  {
    press = true,
    holders = false,
    signal,
  }: { press?: boolean; holders?: boolean; signal?: AbortSignal } = {},
): Promise<void> {
  for (;;) {
    signal?.throwIfAborted()
    if (press && ed.lastPointer && held(ed))
      await untilAborted(onPointerUp(ed, ed.lastPointer), signal)
    else if (ed.pending.size) await untilAborted(Promise.allSettled([...ed.pending]), signal)
    else {
      finishPending(ed)
      if (ed.pending.size) continue
      if (!holders || !ed.busy) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
}

/**
 * A long action's start (an agent's batch, a filter): what is under way ends and lands and no
 * other long action holds the editor (`landed`); only then does `owner` hold it, so nothing
 * before joins what it does. Stopped by `signal` while it waits: nothing is held.
 */
export async function quiesce(
  ed: EditorState,
  owner: string,
  signal?: AbortSignal,
  press = true,
): Promise<void> {
  // two starts waiting together: the first to resume holds, the other waits for it
  do await landed(ed, { press, holders: true, signal })
  while (ed.busy || ed.pending.size)
  ed.hold(owner)
}

/** Patch: the selection takes the texture under the dragged outline, blended at its edge */
export async function finishPatch(ed: EditorState, drag: { from: Point; d: Point } | null) {
  const { doc } = ed
  const mask = doc.selection
  if (ed.busy || !drag || !mask || Math.hypot(drag.d[0], drag.d[1]) < 1) return draw(ed)
  const box = bounds(mask, doc.width, doc.height)
  if (!box || doc.lockedLayer()) return draw(ed)
  ed.hold('patch')
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the blend's module loads and the work starts
    const [{ patchSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const edit = doc.begin('patch')
    edit.touch(...box)
    await patchSelection(
      doc.layer.pixels,
      mask,
      drag.d[0],
      drag.d[1],
      undefined,
      (share) => {
        ed.notice = ed.t('patchingShare', { percent: ed.percent(share) })
      },
      signal,
    )
    // a cancelled patch records no step and leaves the layer as it was
    doc.commit(edit)
    ed.notice = ''
  } catch (error) {
    ed.notice = isPlatformCancellation(error) ? '' : ed.t('patchFailed')
  } finally {
    ed.release('patch')
    ed.longJob = null
    draw(ed)
  }
}

/**
 * Content-aware fill: the selection (or `mask`, the Content-aware fill tool's `outline`) filled
 * from the rest of the picture (PatchMatch). Nothing to fill says what to do instead: select an
 * area first, or (the tool) draw around the object.
 */
export async function contentAwareFill(
  ed: EditorState,
  mask: Uint8Array | null = ed.doc.selection,
  outline = false,
) {
  const { doc } = ed
  // one long action at a time: the keys that would start another do nothing
  if (ed.busy) return
  const box = mask && bounds(mask, doc.width, doc.height)
  if (!mask || !box) {
    ed.notice = lateText(ed.code, outline ? 'contentFillToolHint' : 'selectAreaFirst')
    return
  }
  if (doc.lockedLayer()) return
  ed.hold('content-aware-fill')
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the fill's module loads and the work starts
    const [{ fillSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const edit = doc.begin('contentAwareFill')
    edit.touch(...box)
    await fillSelection(
      doc.layer.pixels,
      mask,
      undefined,
      undefined,
      (share) => {
        ed.notice = ed.t('patchingShare', { percent: ed.percent(share) })
      },
      signal,
    )
    // a cancelled fill records no step and leaves the layer as it was
    doc.commit(edit)
    ed.notice = ''
  } catch (error) {
    ed.notice = isPlatformCancellation(error) ? '' : ed.t('patchFailed')
  } finally {
    ed.release('content-aware-fill')
    if (ed.longJob?.signal === signal) ed.longJob = null
    draw(ed)
  }
}

/** Rotate and flip the image (Image menu): what is under way is applied first, as Enter would */
export async function turnImage(ed: EditorState, turn: Turn) {
  if (ed.text) await commitText(ed)
  finishPending(ed)
  ed.hold('turn-image')
  try {
    await nextPaint()
    ;(await import('../size/turn')).turnImage(ed.doc, turn)
  } finally {
    ed.release('turn-image')
  }
}

/** Fit canvas to content (Image menu), after what is under way is applied */
export async function fitCanvas(ed: EditorState) {
  if (ed.text) await commitText(ed)
  finishPending(ed)
  ed.hold('fit-canvas')
  try {
    await nextPaint()
    ;(await import('../size/fit')).fitCanvas(ed.doc)
  } finally {
    ed.release('fit-canvas')
  }
}

/** the cut-out dialog on the active layer; the notice shows (painted) while the layer is
 * prepared and while the result is applied, the dialog its own progress in between */
export async function removeBackground(ed: EditorState) {
  const { doc } = ed
  ed.hold('remove-background')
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
    c.getContext('2d')!.putImageData(
      new ImageData(new Uint8ClampedArray(layer.pixels.data), doc.width, doc.height),
      0,
      0,
    )
    // the encoding cannot be stopped: its answer is dropped
    const blob = await untilAborted(
      new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png')),
      signal,
    )
    if (!blob) return
    const { openRemoveBackground } = await untilAborted(import('@gladoffice/cutout'), signal)
    // the dialog has its own Cancel
    ed.notice = ''
    ed.longJob = null
    const result = await openRemoveBackground({
      src: blob,
      lang: ed.host.lang,
      target: ed.root,
      signal: ed.closed.signal,
    })
    if (!result) return
    ed.notice = ed.t('removingBackground')
    signal = ed.cancellable()
    const [{ applyAlpha }] = await untilAborted(
      Promise.all([import('../cutout'), nextPaint()]),
      signal,
    )
    doc.edit('removeBackground', (p) => applyAlpha(p, result.pixels), layer)
  } catch (error) {
    if (!isPlatformCancellation(error)) throw error
  } finally {
    ed.notice = ''
    ed.release('remove-background')
    ed.longJob = null
  }
}

/** the picture as a new layer where it lands, the view then showing it (src/paste.ts) */
export async function pastePicture(ed: EditorState, blob: Blob, inPlace = false) {
  const { pastePicture: paste } = await import('../paste')
  const view = await paste(
    ed.doc,
    blob,
    ed.t('layerName', { n: ed.doc.layers.length + 1 }),
    ed.view,
    ed.vw,
    ed.vh,
    inPlace,
  )
  if (view) ed.view = view
  else ed.notice = ed.t('cannotOpen')
}
/** Edit › Paste's clipboard read (src/editor/actions.ts); when refused, Ctrl/⌘+V (whose paste event needs no permission) */
export async function pasteFound(
  ed: EditorState,
  read: Promise<Blob | 'none' | 'refused'>,
  inPlace: boolean,
) {
  const found = await read
  if (found === 'refused')
    ed.notice = ed.t('pastePressKeys', { keys: ed.keyHint(inPlace ? 'pasteInPlace' : 'paste') })
  else if (found === 'none') ed.notice = ed.t('pasteNoPicture')
  else await pastePicture(ed, found, inPlace)
}
/** a dropped picture as Add picture as layer: centred, scaled down to fit, one undo step */
export async function dropPicture(ed: EditorState, file: File) {
  const { doc } = ed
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
  doc.addLayer(
    fitInto(picture, doc.width, doc.height),
    ed.t('layerName', { n: doc.layers.length + 1 }),
    'addPicture',
  )
}

/**
 * a flip or a rotation of the Move tool's options (ToolOptions.svelte): an adjustment of the
 * free transform (started if need be)
 */
export function transformBy(ed: EditorState, change: (q: Quad) => Quad) {
  if (!ed.moving) startTransform(ed)
  if (!ed.moving) return
  ed.moving = { ...ed.moving, quad: change(ed.moving.quad) }
  ed.moving.steps.push(ed.moving.quad)
  ed.frameNudged = -Infinity
  renderTransform(ed)
}

/** the Move tool's double-click on text layer `i`: the Text tool opens its box (Tools › Move, Double-click on a text) */
export async function editTextFromMove(ed: EditorState, i: number, px: number, py: number) {
  if (i !== ed.doc.active || ed.doc.target !== 'pixels') selectLayer(ed, i)
  await choose(ed, 'text')
  if (ed.tool !== 'text') return
  ed.backToMove = true
  await textClick(ed, px, py)
  // the next press starts a new count, so a quick double-click after the box closes opens it again
  ed.lastDown.clicks = 0
}
