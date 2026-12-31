// SPDX-License-Identifier: Apache-2.0
// The image editor's Move tool: a drag, the free transform and the arrow keys
// (docs/spec/image-editor.md, Code layout).
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { TileEdit } from '../history'
import type { Key } from '../i18n'
import { beyond, partIn, type Layer } from '../pixels'
import { Adjustments, type Pending } from '../pending'
import { bounds, shiftMask } from '../selection'
import { boxQuad, contentBox, snapQuad, transformPixels, type Box, type Quad } from '../transform'
import { mover, rebuildAnts, recomposite } from './canvas'
import { setSelection } from './select'
import { captureSelection } from './commands'
import type { EditorState } from './state.svelte'

/**
 * What a move that lands waits for: the code that keeps the pixels it takes past the canvas,
 * fetched while idle with the long actions; undefined once it is there. Offline before it was
 * cached the move lands all the same, cut at the canvas's edge.
 */
export const outsideCode = (): Promise<void> | undefined =>
  beyond.code
    ? undefined
    : import('../outside').then(
        () => {},
        () => {},
      )

/** a layer's content box, its pixels outside the canvas included */
const contentOf = (l: Layer): Box | null =>
  l.outside ? beyond.code!.contentBounds(l) : contentBox(l.pixels)

/**
 * The Move tool's Auto-select (docs/spec/image-editor.md, Tools › Move): the index of the
 * topmost visible pixel layer with a visible pixel at the picture point (x, y), its alpha
 * through the layer's opacity, its mask and its groups' opacity at least 8 of 255; -1 for none.
 */
export function layerAt(doc: PictureDoc, x: number, y: number, boxOf = contentOf): number {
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
  boxOf = contentOf,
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
    const held = partIn(layer.pixels, [px, py, px + 1, py + 1])
    const own = held ? held.from.data[(held.y * held.from.width + held.x) * 4 + 3]! / 255 : 0
    let alpha = (lettering ? 1 : own) * layer.opacity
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
  // none: the active layer, or the chosen ones or a group's in one frame (Several layers)
  one?: Layer,
  // null: the layer's content box even with a selection (Align)
  mask = ed.doc.selection,
) {
  const { doc } = ed
  const several = one ? null : mover.code?.movable(ed)
  if (several) return mover.code!.startSeveral(ed, several, label, framed, copy, mask)
  const layer = one ?? doc.layer
  // without a selection the whole layer moves, its pixels outside the canvas too
  const box = mask ? bounds(mask, doc.width, doc.height) : contentOf(layer)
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
type Moving = NonNullable<EditorState['moving']>
export const partsOf = (moving: Moving) => moving.parts ?? [moving]
/** where the frame puts a part's box, its corners on whole pixels with Snap to pixels (Pixel art) */
export function landing(ed: EditorState, { at, quad }: Moving, box: Box): Quad {
  const q = at ? at(quad, box) : quad
  return ed.pixel.snap ? snapQuad(q) : q
}
export function renderTransform(ed: EditorState) {
  // a drag's live picture (./move-live.ts) gives way to the moved pixels themselves
  ed.live?.drop()
  const { doc, moving } = ed
  if (!moving) return
  let moved: Uint8Array | null = null
  for (const part of partsOf(moving)) {
    const p = part.layer.pixels
    p.data.set(part.base)
    const quad = landing(ed, moving, part.box)
    moved =
      beyond.code?.movedOut(doc, part, quad, ed.pixel.snap) ??
      transformPixels(p, part.mask, part.box, quad, part.copy, ed.pixel.snap)
  }
  if (moving.mask) {
    doc.selection = moved
    rebuildAnts(ed)
  }
  recomposite(ed)
}
/** says that a move was refused, as it would leave nothing of a layer (Pixels outside the canvas) */
export function sayTooFar(ed: EditorState) {
  void import('../late/strings.svelte').then(
    (late) => (ed.notice = late.lateText(ed.code, 'tooFar')),
  )
}
export function commitTransform(ed: EditorState) {
  if (!ed.moving) return
  // a commit during a drag (Enter, Apply, a step) applies the frame where it is now
  if (ed.grab) renderTransform(ed)
  const { moving } = ed
  const { edit, quad, box, join } = moving
  const refused = partsOf(moving).some((part) => part.stays)
  if (refused) sayTooFar(ed)
  // or every adjustment stepped back: nothing to apply
  if (refused || quad.every(([x, y], i) => x === boxQuad(box)[i]![0] && y === boxQuad(box)[i]![1]))
    return cancelTransform(ed)
  ed.moving = null
  ed.grab = null
  land(ed, moving)
  // an Alt-drag's move joins the duplicate's step
  if (join) ed.doc.commitInto(edit, join)
  else ed.doc.commit(edit)
}
/** what the frame does beside the pixels goes into each part's edit: the outside, the shape or text */
export function land(ed: EditorState, moving: Moving) {
  for (const { edit, layer, outside, box, mask } of partsOf(moving)) {
    beyond.code?.withOutside(edit, layer, outside)
    mapShape(ed, layer, edit, box, landing(ed, moving, box), mask)
  }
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
  for (const part of partsOf(moving)) part.layer.pixels.data.set(part.base)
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
    void ed.enqueue(async () => {
      const layer = target()
      if (layer) (await import('./long-actions')).nudgePixels(ed, layer, dx, dy, now)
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
