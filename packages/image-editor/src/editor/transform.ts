// SPDX-License-Identifier: Apache-2.0
// The image editor's Move tool: a drag, the free transform and the arrow keys
// (docs/spec/image-editor.md, Code layout).
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { TileEdit } from '../history'
import type { Key } from '../i18n'
import type { Layer } from '../pixels'
import { Adjustments, type Pending } from '../pending'
import { bounds, shiftMask } from '../selection'
import { boxQuad, contentBox, snapQuad, transformPixels, type Box, type Quad } from '../transform'
import { rebuildAnts, recomposite } from './canvas'
import { setSelection } from './select'
import { captureSelection } from './commands'
import type { EditorState } from './state.svelte'

/**
 * The Move tool's Auto-select (docs/spec/image-editor.md, Tools › Move): the index of the
 * topmost visible pixel layer with a visible pixel at the picture point (x, y), its alpha
 * through the layer's opacity, its mask and its groups' opacity at least 8 of 255; -1 for none.
 */
export function layerAt(
  doc: PictureDoc,
  x: number,
  y: number,
  boxOf = (l: Layer) => contentBox(l.pixels),
): number {
  return layersAt(doc, x, y, boxOf, true)[0] ?? -1
}

/**
 * every layer that shows at (x, y), the topmost first, as `layerAt` finds one (Move's
 * right-click list, Tools › Move); `first`: stop at the topmost
 */
export function layersAt(
  doc: PictureDoc,
  x: number,
  y: number,
  boxOf = (l: Layer) => contentBox(l.pixels),
  first = false,
): number[] {
  const found: number[] = []
  const px = Math.floor(x)
  const py = Math.floor(y)
  if (px < 0 || py < 0 || px >= doc.width || py >= doc.height) return found
  const p = py * doc.width + px
  const byId = new Map(doc.layers.map((l) => [l.id, l]))
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i]!
    if (layer.kind || !layer.visible || layer.pixels.width !== doc.width) continue
    // a text layer by its lettering's box: its source's box moved with its content
    const b = layer.text?.box
    const at = b && (boxOf(layer) ?? b)
    const lettering =
      at && x >= at[0] && y >= at[1] && x < at[0] + b[2] - b[0] && y < at[1] + b[3] - b[1]
    let alpha = (lettering ? 1 : layer.pixels.data[p * 4 + 3]! / 255) * layer.opacity
    if (layer.mask && layer.mask.visible) alpha *= layer.mask.pixels.data[p * 4]! / 255
    for (
      let up = layer.parent === undefined ? undefined : byId.get(layer.parent);
      up && alpha > 0;
      up = up.parent === undefined ? undefined : byId.get(up.parent)
    )
      alpha = up.visible ? alpha * up.opacity : 0
    if (alpha * 255 < 8) continue
    found.push(i)
    if (first) break
  }
  return found
}

/**
 * starts moving the selection's pixels (or, without one, the layer's content box); `copy`
 * leaves the selected pixels in place (Alt-drag); returns what `moving` became
 */
export function startTransform(
  ed: EditorState,
  label: Key = 'freeTransform',
  framed = true,
  copy = false,
  layer = ed.doc.layer,
  // null: the layer's content box even with a selection (Align)
  mask = ed.doc.selection,
) {
  const { doc } = ed
  const box = mask ? bounds(mask, doc.width, doc.height) : contentBox(layer.pixels)
  // a locked layer refuses (and says so; Layer model › Lock)
  if (!box || doc.lockedLayer(layer)) return null
  // a shape layer keeps its shape when the step maps it (shapeMoves); a text layer its text
  // when the step only moves it (mapShape)
  const edit = doc.begin(label, layer, !mask && (!!layer.text || !!shapeMoves.map))
  if (!edit) return null
  edit.touchAll()
  const quad = boxQuad(box)
  return (ed.moving = {
    box,
    quad,
    layer,
    base: new Uint8ClampedArray(layer.pixels.data),
    mask,
    edit,
    framed,
    steps: new Adjustments(quad),
    copy: copy && !!mask,
    join: null,
  })
}
/** the frame's corners on whole pixels with Snap to pixels (Pixel art) */
const snapped = (ed: EditorState, q: Quad): Quad => (ed.pixel.snap ? snapQuad(q) : q)
export function renderTransform(ed: EditorState) {
  // a drag's live picture (./move-live.ts) gives way to the moved pixels themselves
  ed.live?.drop()
  const { doc, moving } = ed
  if (!moving) return
  const p = moving.layer.pixels
  p.data.set(moving.base)
  const moved = transformPixels(
    p,
    moving.mask,
    moving.box,
    snapped(ed, moving.quad),
    moving.copy,
    ed.pixel.snap,
  )
  if (moving.mask) {
    doc.selection = moved
    rebuildAnts(ed)
  }
  recomposite(ed)
}
export function commitTransform(ed: EditorState) {
  if (!ed.moving) return
  // a commit during a drag (Enter, Apply, a step) applies the frame where it is now
  if (ed.grab) renderTransform(ed)
  const { edit, quad, box, join, mask, layer } = ed.moving
  // every adjustment stepped back: nothing to apply
  if (quad.every(([x, y], i) => x === boxQuad(box)[i]![0] && y === boxQuad(box)[i]![1]))
    return cancelTransform(ed)
  ed.moving = null
  ed.grab = null
  mapShape(ed, layer, edit, box, snapped(ed, quad), mask)
  // an Alt-drag's move joins the duplicate's step
  if (join) ed.doc.commitInto(edit, join)
  else ed.doc.commit(edit)
}
/**
 * a shape layer moved or transformed without a selection keeps its geometry, mapped; a text
 * layer its text, moved or in its transform (src/text/commit.ts, loaded with every text
 * layer), else the step rasterizes it (Text stays editable)
 */
function mapShape(
  ed: EditorState,
  layer: Layer,
  edit: TileEdit,
  box: Box,
  quad: Quad,
  mask: Uint8Array | null,
) {
  const { doc } = ed
  if (mask) return
  if (layer.shape) shapeMoves.map?.(doc, edit, box, quad, layer)
  else if (layer.text && !shapeMoves.text?.(doc, edit, box, quad, layer)) withShape(edit, layer)
}
export function cancelTransform(ed: EditorState) {
  const { doc, moving } = ed
  if (!moving) return
  ed.live?.drop()
  moving.layer.pixels.data.set(moving.base)
  doc.selection = moving.mask
  ed.moving = null
  ed.grab = null
  rebuildAnts(ed)
  recomposite(ed)
}
/** the Move tool's pending transform (a drag under way, or the free transform) */
export function transformPending(ed: EditorState): Pending | null {
  const m = ed.moving
  if (!m) return null
  const show = () => {
    ed.grab = null
    if (!ed.moving) return
    ed.moving = { ...ed.moving, quad: m.steps.current }
    renderTransform(ed)
  }
  return {
    undo: () => (m.steps.undo() ? show() : cancelTransform(ed)),
    redo: () => {
      if (m.steps.redo()) show()
    },
    canRedo: m.steps.canRedo,
  }
}

/** the arrow keys: the selection's outline, or with the Move tool its pixels (or the layer's) */
export function nudge(ed: EditorState, e: KeyboardEvent, by: number): boolean {
  const { doc } = ed
  const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[
    e.key
  ]
  if (!d) return false
  captureSelection(ed)
  const [dx, dy] = d as [number, number]
  if (ed.tool === 'move') {
    const shift = (q: Quad) => q.map(([x, y]) => [x + dx, y + dy]) as Quad
    const now = performance.now()
    if (ed.moving?.framed) {
      // inside the pending free transform: its frame moves, a run of nudges as one adjustment
      ed.queue.input(() => {
        ed.moving = { ...ed.moving!, quad: shift(ed.moving!.quad) }
        ed.moving.steps.push(ed.moving.quad, now - ed.frameNudged < 1000)
        renderTransform(ed)
      })
      // the second counts from the end of this nudge: a slow one still joins the next
      ed.frameNudged = performance.now()
      return true
    }
    // a drag under way keeps the pixels
    if (ed.moving) return true
    const target = doc.captureTarget()
    void ed.enqueue(() => {
      const layer = target()
      if (!layer) return
      // applied at once; nudges less than a second apart are one undo step, the second
      // counted from the end of the last nudge (a slow one still joins the next). The run's
      // step is taken back and the whole offset applied from before the run, so the history
      // holds one copy of the layer, not one per nudge.
      const join = ed.nudged.layer === layer && now - ed.nudged.time < 1000 ? ed.nudged : null
      const run = join?.step && doc.history.cancelLast(join.step) ? join : null
      const [ox, oy] = run ? run.offset : [0, 0]
      const mask = run ? run.mask : doc.selection
      const started = startTransform(ed, 'move', false, false, layer, mask)
      if (!started) return
      const quad = started.quad.map(([x, y]) => [x + ox + dx, y + oy + dy]) as Quad
      ed.moving = { ...started, quad }
      renderTransform(ed)
      const { edit } = started
      ed.moving = null
      mapShape(ed, layer, edit, started.box, quad, started.mask)
      const step = doc.commitInto(edit)
      ed.nudged = { time: performance.now(), step, layer, offset: [ox + dx, oy + dy], mask }
    })
    return true
  }
  const geometry = doc.geometry
  if (!doc.selection) return false
  void ed.enqueue(() => {
    const mask = doc.selection
    if (!mask || doc.geometry !== geometry) return
    setSelection(ed, shiftMask(mask, doc.width, doc.height, dx, dy))
    // one step a run of nudges less than a second apart, counted from the end of the last
    const { time, step } = ed.outlineNudged
    ed.outlineNudged = {
      time: performance.now(),
      step: doc.selectionStep('nudgeOutline', performance.now() - time < 1000 ? step : null),
    }
  })
  return true
}
