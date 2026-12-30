// SPDX-License-Identifier: Apache-2.0
// The image editor's long actions, loaded on their first use (docs/spec/image-editor.md,
// Budgets): Patch and Content-aware fill, the Image menu's turns and Fit canvas, and Remove
// background, a pasted or dropped picture's new layer and the Move tool's double-click on a
// text, the Move options' flips and turns, its nudges, and Content-aware fill's hint. The first open keeps
// only the calls (src/editor/actions.ts, src/editor/pointer.ts).
import '../late/words'
import { modalAnswer } from './modal-answer'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { isPlatformCancellation } from '@gladoffice/platform'
import { dialogAnswer } from '../tools/context'
import type { Point, Quad } from '../transform'
import { withOutside } from '../outside'
import { fitInto } from '../fit-into'
import type { Layer } from '../pixels'
import { lateText } from '../late/strings.svelte'
import { bounds } from '../selection'
import type { Turn } from '../size/turn'
import { draw } from './canvas'
import { choose } from './commands'
import type { EditorState } from './state.svelte'
import { textClick } from './text.svelte'
import { cancelTransform, mapShape, renderTransform, startTransform } from './transform'

/** Patch: the selection takes the texture under the dragged outline, blended at its edge */
export async function finishPatch(
  ed: EditorState,
  layer: Layer,
  mask: Uint8Array,
  [dx, dy]: Point,
) {
  const { doc } = ed
  const box = bounds(mask, doc.width, doc.height)
  if (!box) return draw(ed)
  ed.hold('patch')
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the blend's module loads and the work starts
    const [{ patchSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const edit = doc.begin('patch', layer)
    if (!edit) return
    edit.touch(...box)
    await patchSelection(
      layer.pixels,
      mask,
      dx,
      dy,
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
 * Content-aware fill with nothing to fill says what to do instead: select an area first, or
 * (the tool's `outline`) draw around the object
 */
export function contentAwareFillHint(ed: EditorState, outline: boolean) {
  ed.notice = lateText(ed.code, outline ? 'contentFillToolHint' : 'selectAreaFirst')
}

/**
 * Content-aware fill: the selection (or `mask`, the Content-aware fill tool's outline) filled
 * from the rest of the picture (PatchMatch), on the layer `target` requested
 */
export async function contentAwareFill(
  ed: EditorState,
  target: () => Layer | undefined,
  mask: Uint8Array,
  smart: boolean,
) {
  const { doc } = ed
  ed.notice = ed.t('patching')
  const signal = ed.cancellable()
  try {
    // the notice paints before the fill's module loads and the work starts
    const [{ fillSelection }] = await Promise.all([import('../patch'), nextPaint()])
    signal.throwIfAborted()
    const layer = target()
    if (!layer) return
    const box = bounds(mask, doc.width, doc.height)
    if (!box) return
    const edit = doc.begin('contentAwareFill', layer)
    if (!edit) return
    edit.touch(...box)
    await fillSelection(
      layer.pixels,
      mask,
      undefined,
      undefined,
      (share) => {
        ed.notice = ed.t('patchingShare', { percent: ed.percent(share) })
      },
      signal,
      smart,
    )
    // a cancelled fill records no step and leaves the layer as it was
    doc.commit(edit)
    ed.notice = ''
  } catch (error) {
    ed.notice = isPlatformCancellation(error) ? '' : ed.t('patchFailed')
  } finally {
    if (ed.notice === ed.t('patching')) ed.notice = ''
    if (ed.longJob?.signal === signal) ed.longJob = null
    draw(ed)
  }
}

/** Rotate and flip the image (Image menu): what is under way is applied first, as Enter would */
export async function turnImage(ed: EditorState, turn: Turn) {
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
  ed.hold('fit-canvas')
  try {
    await nextPaint()
    ;(await import('../size/fit')).fitCanvas(ed.doc)
  } finally {
    ed.release('fit-canvas')
  }
}

/** Image › Reveal All (Pixels outside the canvas), after what is under way is applied */
export async function revealAll(ed: EditorState) {
  ed.hold('reveal-all')
  try {
    await nextPaint()
    ;(await import('../size/reframe')).revealAll(ed.doc)
  } finally {
    ed.release('reveal-all')
  }
}

/** the cut-out dialog on the active layer; the notice shows (painted) while the layer is
 * prepared and while the result is applied, the dialog its own progress in between */
export function removeBackground(ed: EditorState) {
  const target = ed.doc.captureTarget()
  return ed.enqueue(
    () => {
      const layer = target()
      if (layer) return removeLayerBackground(ed, layer)
    },
    { finish: true },
  )
}
async function removeLayerBackground(ed: EditorState, layer: Layer) {
  const { doc } = ed
  ed.hold('remove-background')
  ed.notice = ed.t('removingBackground')
  // the notice's Cancel and Escape: nothing opens or changes after it
  let signal = ed.cancellable()
  try {
    await nextPaint()
    signal.throwIfAborted()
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
    // closed when the editor closes or another request replaces it (modalAnswer)
    const result = await modalAnswer(ed, (signal) =>
      openRemoveBackground({
        src: blob,
        lang: ed.host.lang,
        target: ed.root,
        signal,
      }),
    )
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

/** Place a clipboard picture in its requested selection or explain an unsuccessful read. */
export async function pasteFound(
  ed: EditorState,
  found: { blob: Blob; bytes: Uint8Array } | 'none' | 'refused' | 'unreadable',
  inPlace: boolean,
  geometry: number,
  selection: Uint8Array | null,
) {
  if (found === 'refused')
    return void (ed.notice = ed.t('pastePressKeys', {
      keys: ed.keyHint(inPlace ? 'pasteInPlace' : 'paste'),
    }))
  if (found === 'unreadable') return void (ed.notice = ed.t('cannotOpen'))
  if (found === 'none') return void (ed.notice = ed.t('pasteNoPicture'))
  const { pastePicture } = await import('../paste')
  const view = await pastePicture(
    ed.doc,
    found,
    ed.t('layerName', { n: ed.doc.layers.length + 1 }),
    ed.view,
    ed.vw,
    ed.vh,
    inPlace,
    geometry,
    selection,
  )
  if (view) ed.view = view
  else ed.notice = ed.t('cannotOpen')
}
/** a dropped picture as Add picture as layer: centred, scaled down to fit, one undo step */
export async function dropPicture(ed: EditorState, file: File, signal: AbortSignal) {
  const { decode } = await import('../codec')
  try {
    const picture = (
      await decode(file, {
        choosePage: async (pages) => {
          const { default: PdfPage } = await import('../formats/PdfPage.svelte')
          return dialogAnswer<number>((done, replaced) =>
            ed.ctx.dialog(PdfPage, { pages, done }, { replaced, signal }),
          )
        },
      })
    ).pixels
    if (!ed.lifetime.signal.aborted)
      ed.doc.addLayer(
        fitInto(picture, ed.doc.width, ed.doc.height),
        ed.t('layerName', { n: ed.doc.layers.length + 1 }),
        'addPicture',
      )
  } catch (error) {
    if (!isPlatformCancellation(error)) ed.notice = ed.t('cannotOpen')
    return
  }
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

/**
 * an arrow key of the Move tool pressed at `now`: the selection's pixels, or the layer, moved
 * by (dx, dy) and applied at once. Nudges less than a second apart are one undo step, the
 * second counted from the end of the last nudge (a slow one still joins the next). The run's
 * step is taken back and the whole offset applied from before the run, so the history holds
 * one copy of the layer, not one per nudge.
 */
export function nudgePixels(ed: EditorState, layer: Layer, dx: number, dy: number, now: number) {
  const { doc } = ed
  const join = ed.nudged.layer === layer && now - ed.nudged.time < 1000 ? ed.nudged : null
  const run = join?.step && doc.history.cancelLast(join.step) ? join : null
  const [ox, oy] = run ? run.offset : [0, 0]
  const mask = run ? run.mask : doc.selection
  const started = startTransform(ed, 'move', false, false, layer, mask)
  if (!started) return
  let offset: readonly [number, number] = [ox + dx, oy + dy]
  const place = () => {
    const quad = started.quad.map(([x, y]) => [x + offset[0], y + offset[1]]) as Quad
    ed.moving = { ...started, quad }
    renderTransform(ed)
    return ed.moving
  }
  let placed = place()
  // nothing of the layer would be kept there: it stays where the run had brought it
  if (placed.stays) {
    if (!run) return cancelTransform(ed)
    offset = run.offset
    placed = place()
  }
  const { quad, edit, outside } = placed
  withOutside(edit, layer, outside)
  ed.moving = null
  mapShape(ed, layer, edit, started.box, quad, started.mask)
  const step = doc.commitInto(edit)
  ed.nudged = { time: performance.now(), step, layer, offset, mask }
}

/** the Move tool's double-click on text layer `i`: the Text tool opens its box (Tools › Move, Double-click on a text) */
export async function editTextFromMove(ed: EditorState, i: number, px: number, py: number) {
  ed.doc.active = i
  ed.doc.target = 'pixels'
  ed.version++
  await choose(ed, 'text')
  if (ed.tool !== 'text') return
  ed.backToMove = true
  await textClick(ed, px, py)
  // the next press starts a new count, so a quick double-click after the box closes opens it again
  ed.lastDown.clicks = 0
}
