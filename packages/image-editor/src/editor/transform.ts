// SPDX-License-Identifier: Apache-2.0
// The image editor's Move tool: a drag, the free transform and the arrow keys
// (docs/spec/image-editor.md, Code layout).
import { shapeMoves, withShape, type PictureDoc } from '../doc'
import type { TileEdit } from '../history'
import type { Key } from '../i18n'
import { flattenBox, styled, type Layer } from '../pixels'
import { Adjustments, type Pending } from '../pending'
import { bounds, shiftMask } from '../selection'
import { boxQuad, contentBox, transformPixels, type Box, type Quad } from '../transform'
import { draw, rebuildAnts, recomposite } from './canvas'
import { setSelection } from './select'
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
  const px = Math.floor(x)
  const py = Math.floor(y)
  if (px < 0 || py < 0 || px >= doc.width || py >= doc.height) return -1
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
    if (alpha * 255 >= 8) return i
  }
  return -1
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
  whole = false,
) {
  const { doc } = ed
  // `whole`: the layer's content box even with a selection (Align)
  const mask = whole ? null : doc.selection
  const box = mask ? bounds(mask, doc.width, doc.height) : contentBox(doc.layer.pixels)
  // a locked layer refuses (and says so; Layer model › Lock)
  if (!box || doc.lockedLayer()) return null
  // a shape layer keeps its shape when the step maps it (shapeMoves); a text layer its text
  // when the step only moves it (mapShape)
  const edit = doc.begin(label, undefined, !mask && (!!doc.layer.text || !!shapeMoves.map))
  edit.touchAll()
  const quad = boxQuad(box)
  return (ed.moving = {
    box,
    quad,
    base: new Uint8ClampedArray(doc.layer.pixels.data),
    mask,
    edit,
    framed,
    steps: new Adjustments(quad),
    copy: copy && !!mask,
    join: null,
  })
}
export function renderTransform(ed: EditorState) {
  dropLive(ed)
  applyMove(ed)
}
/** the moved pixels applied to the layer from the original, then the picture composited in `dirty` (all of it by default) */
function applyMove(ed: EditorState, dirty?: Box) {
  const { doc, moving } = ed
  if (!moving) return
  const p = doc.layer.pixels
  p.data.set(moving.base)
  const moved = transformPixels(p, moving.mask, moving.box, moving.quad, moving.copy)
  if (moving.mask) {
    doc.selection = moved
    rebuildAnts(ed)
  }
  recomposite(ed, dirty)
}
export function commitTransform(ed: EditorState) {
  if (!ed.moving) return
  const { edit, quad, box, join, mask } = ed.moving
  // every adjustment stepped back: nothing to apply
  if (quad.every(([x, y], i) => x === boxQuad(box)[i]![0] && y === boxQuad(box)[i]![1]))
    return cancelTransform(ed)
  ed.moving = null
  ed.grab = null
  mapShape(ed, edit, box, quad, mask)
  // an Alt-drag's move joins the duplicate's step
  if (join) ed.doc.commitInto(edit, join)
  else ed.doc.commit(edit)
}
/**
 * a shape layer moved or transformed without a selection keeps its geometry, mapped; a text
 * layer its text, moved or in its transform (src/text/commit.ts, loaded with every text
 * layer), else the step rasterizes it (Text stays editable)
 */
function mapShape(ed: EditorState, edit: TileEdit, box: Box, quad: Quad, mask: Uint8Array | null) {
  const { doc } = ed
  if (mask) return
  if (doc.layer.shape) shapeMoves.map?.(doc, edit, box, quad)
  else if (doc.layer.text && !shapeMoves.text?.(doc, edit, box, quad)) withShape(edit, doc.layer)
}
export function cancelTransform(ed: EditorState) {
  const { doc, moving } = ed
  if (!moving) return
  dropLive(ed)
  doc.layer.pixels.data.set(moving.base)
  doc.selection = moving.mask
  ed.moving = null
  ed.grab = null
  rebuildAnts(ed)
  recomposite(ed)
}
// ---- live pixels (docs/spec/image-editor.md, Tools › Move › Live pixels) ----
/** a layer the plain compositor draws as the layer model would: over what is beneath, with its opacity */
const plain = (l: Layer) =>
  !l.kind && !l.mask && (!l.blend || l.blend === 'normal') && !styled(l) && l.parent === undefined
const quadBox = (q: Quad): Box => [
  Math.min(...q.map((c) => c[0])),
  Math.min(...q.map((c) => c[1])),
  Math.max(...q.map((c) => c[0])),
  Math.max(...q.map((c) => c[1])),
]
const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]
function dropLive(ed: EditorState) {
  if (ed.live?.queued) cancelAnimationFrame(ed.live.queued)
  ed.live = null
}
function canvasOf(width: number, height: number, data: Uint8ClampedArray) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  c.getContext('2d')!.putImageData(
    new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height),
    0,
    0,
  )
  return c
}
/**
 * the live picture of a drag, built at its first move: the picture composited once without
 * the moved pixels (into the composite), the layers above the active one, and the moved
 * pixels themselves, which every paint draws at the frame between the two
 */
function startLive(
  ed: EditorState,
  grab: NonNullable<EditorState['grab']>,
  moving: NonNullable<EditorState['moving']>,
): NonNullable<EditorState['live']> {
  const { doc } = ed
  const { layers, width } = doc
  const i = doc.active
  const layer = doc.layer
  const above = layers.slice(i + 1)
  const rebuild = () => {
    if (ed.moving?.edit !== moving.edit || ed.grab !== grab) {
      // the drag is over: the picture as it is
      ed.live = null
      return recomposite(ed)
    }
    ed.live = startLive(ed, grab, ed.moving)
    draw(ed)
  }
  const live = {
    grab,
    edit: moving.edit,
    exact: true,
    sprite: null,
    above: null,
    opacity: layer.opacity,
    last: grab.quad,
    queued: 0,
    rebuild,
  }
  if (doc.view || !plain(layer) || layer.pixels.width !== width || !above.every(plain)) return live
  // the moved pixels lifted out of the original, as transformPixels lifts them
  const { box, base, mask, copy } = moving
  const [x0, y0, x1, y1] = box
  const bw = x1 - x0
  const bh = y1 - y0
  const rest = copy ? base : new Uint8ClampedArray(base)
  const lifted = new Uint8ClampedArray(bw * bh * 4)
  for (let y = 0; y < bh; y++)
    for (let x = 0; x < bw; x++) {
      const q = (y + y0) * width + x + x0
      const m = mask ? mask[q]! : 255
      const k = (y * bw + x) * 4
      lifted.set(base.subarray(q * 4, q * 4 + 3), k)
      lifted[k + 3] = (base[q * 4 + 3]! * m) / 255
      if (!copy) rest[q * 4 + 3] = (base[q * 4 + 3]! * (255 - m)) / 255
    }
  const under = [...layers.slice(0, i), { ...layer, pixels: { ...layer.pixels, data: rest } }]
  const view = Object.assign(Object.create(doc) as PictureDoc, { layers: under })
  const picture = view.flattenBox([0, 0, width, doc.height])
  ed.compositeCtx.putImageData(
    new ImageData(picture.data as Uint8ClampedArray<ArrayBuffer>, width, doc.height),
    0,
    0,
  )
  const top = above.some((l) => l.visible)
    ? flattenBox(above, width, [0, 0, width, doc.height])
    : null
  return {
    ...live,
    exact: false,
    sprite: layer.visible && bw > 0 && bh > 0 ? canvasOf(bw, bh, lifted) : null,
    above: top && canvasOf(width, doc.height, top.data),
  }
}
/**
 * a drag of the Move tool moved (a Move, or the free transform's frame or a handle): the moved
 * pixels show at the frame at the next paint; with the layer model, the frame is applied to
 * the layer and the area it touched composited, at most once a frame
 */
export function showMove(ed: EditorState) {
  const { moving, grab } = ed
  if (!moving || !grab) return draw(ed)
  let live = ed.live
  if (!live || live.grab !== grab || live.edit !== moving.edit) {
    dropLive(ed)
    live = ed.live = startLive(ed, grab, moving)
  }
  if (!live.exact) return draw(ed)
  if (live.queued) return
  const current = live
  current.queued = requestAnimationFrame(() => {
    current.queued = 0
    const m = ed.moving
    if (ed.live !== current || ed.grab !== grab || !m) return
    const [ax, ay, bx, by] = union(union(m.box, quadBox(current.last)), quadBox(m.quad))
    current.last = m.quad
    applyMove(ed, [Math.floor(ax) - 1, Math.floor(ay) - 1, Math.ceil(bx) + 1, Math.ceil(by) + 1])
  })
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
  const [dx, dy] = d as [number, number]
  if (ed.tool === 'move') {
    const shift = (q: Quad) => q.map(([x, y]) => [x + dx, y + dy]) as Quad
    const now = performance.now()
    if (ed.moving?.framed) {
      // inside the pending free transform: its frame moves, a run of nudges as one adjustment
      ed.moving = { ...ed.moving, quad: shift(ed.moving.quad) }
      ed.moving.steps.push(ed.moving.quad, now - ed.frameNudged < 1000)
      renderTransform(ed)
      // the second counts from the end of this nudge: a slow one still joins the next
      ed.frameNudged = performance.now()
      return true
    }
    // a drag under way keeps the pixels
    if (ed.moving) return true
    const started = startTransform(ed, 'move', false)
    if (!started) return true
    const quad = shift(started.quad)
    ed.moving = { ...started, quad }
    renderTransform(ed)
    // applied at once; nudges less than a second apart are one undo step, the second
    // counted from the end of the last nudge (a slow one still joins the next)
    const { edit } = started
    ed.moving = null
    mapShape(ed, edit, started.box, quad, started.mask)
    const step = doc.commitInto(edit, now - ed.nudged.time < 1000 ? ed.nudged.step : null)
    ed.nudged = { time: performance.now(), step }
    return true
  }
  if (!doc.selection) return false
  setSelection(ed, shiftMask(doc.selection, doc.width, doc.height, dx, dy))
  // one step a run of nudges less than a second apart, counted from the end of the last
  const { time, step } = ed.outlineNudged
  ed.outlineNudged = {
    time: performance.now(),
    step: doc.selectionStep('nudgeOutline', performance.now() - time < 1000 ? step : null),
  }
  return true
}
