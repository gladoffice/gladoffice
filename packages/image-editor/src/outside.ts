// SPDX-License-Identifier: Apache-2.0
// Pixels outside the canvas (docs/spec/image-editor.md, Pixels outside the canvas): a layer's
// canvas part stays `layer.pixels`, which every tool paints, and what lies past the edges is
// kept beside it in `layer.outside`. A "whole" layer is both put together on one buffer, for
// the few steps that move pixels across the edge (Move, Canvas size, Crop, Reveal All, turns).
import type { PictureDoc } from './doc'
import type { FilterDef, FilterValues } from './filters/def'
import type { TileEdit } from './history'
import type { Key } from './i18n'
import { beyond, blank, over, type Layer, type Pixels } from './pixels'
import { boxQuad, liftPixels, placePixels, transformPixels, type Box, type Quad } from './transform'
import {
  contentBounds,
  copyOver,
  filled,
  keptBox,
  splitWhole,
  union,
  wholeBox,
  wholeLayer,
  type Fill,
  type Holder,
  type Outside,
  type Whole,
} from './whole'

export { contentBounds, keptBox, splitWhole, wholeBox, wholeLayer, type Fill, type Outside }

/** the box round `quad` on whole pixels */
export const quadBounds = (quad: readonly (readonly [number, number])[]): Box => {
  const xs = quad.map((c) => c[0])
  const ys = quad.map((c) => c[1])
  return [
    Math.floor(Math.min(...xs)),
    Math.floor(Math.min(...ys)),
    Math.ceil(Math.max(...xs)),
    Math.ceil(Math.max(...ys)),
  ]
}

/** the layer's whole box with its top-left corner on a `grid` laid from the canvas's (a filter's cells) */
function gridBox(layer: Holder, grid = 1): Box {
  const [x0, y0, x1, y1] = wholeBox(layer)
  return [Math.floor(x0 / grid) * grid, Math.floor(y0 / grid) * grid, x1, y1]
}

/** `edit`'s step also sets `layer.outside` to `after`, back on undo (a move past the edge) */
export function withOutside(edit: TileEdit, layer: Layer, after: Outside | undefined): void {
  const before = layer.outside
  if (before === after) return
  const finish = edit.finish.bind(edit)
  const set = (o: Outside | undefined) => {
    if (o) layer.outside = o
    else delete layer.outside
  }
  edit.finish = () => {
    const step = finish()
    if (step) set(after)
    return (
      step && {
        ...step,
        // both: the step that made `before` may be gone from the history (its oldest steps
        // dropped) or never there (a file's own), and this one still holds it
        holds: [...(step.holds ?? []), ...[before, after].flatMap((o) => (o ? [o.pixels] : []))],
        undo: () => (step.undo(), set(before)),
        redo: () => (step.redo(), set(after)),
      }
    )
  }
}

/** what an empty pixel of `layer` in `doc` is: white on a mask, transparent on a layer */
export const fillOf = (doc: PictureDoc, layer: Layer): Fill =>
  doc.layers.some((l) => l.mask === layer) ? 255 : 0

/**
 * what an adjustment or a filter runs on when nothing is selected: the whole of a layer with
 * pixels outside the canvas as one picture, so a blur runs across the edge (Photoshop changes
 * the whole layer). Null: the canvas part alone, as the layer has none, or the filter is laid
 * out on the canvas's frame (a vignette) or carries a mask of the canvas's size
 */
export function filterWhole(
  doc: PictureDoc,
  layer: Layer,
  def?: Pick<FilterDef, 'grid' | 'framed' | 'data'>,
  values: FilterValues = {},
): Whole | null {
  if (!layer.outside || def?.data || def?.framed?.(values)) return null
  return wholeLayer(layer, fillOf(doc, layer), gridBox(layer, def?.grid?.(values)))
}

/** `whole` (`filterWhole`) with its pixels changed to `result`, as one undo step named `label` */
export function applyWhole(
  doc: PictureDoc,
  label: Key,
  layer: Layer,
  whole: Whole,
  result: Pixels,
): void {
  if (doc.lockedLayer(layer)) return
  const e = doc.begin(label, layer)
  if (!e) return
  e.touchAll()
  const { width, height, data } = layer.pixels
  const next = splitWhole({ ...whole, pixels: result }, width, height, fillOf(doc, layer))
  data.set(next.pixels.data)
  withOutside(e, layer, next.outside)
  doc.commit(e)
}

/**
 * a layer on a new `width` × `height` canvas once a step maps its whole box onto `quad` (new
 * canvas pixels), sampled bilinearly as the free transform samples: Rotate by angle and a
 * straightened crop. The whole is turned once, so outside pixels that land on the new canvas
 * come onto it.
 */
export function placedWhole(
  layer: Holder,
  quad: Quad,
  width: number,
  height: number,
  fill: Fill = 0,
): { pixels: Pixels; outside?: Outside | undefined } {
  const whole = wholeLayer(layer, fill)
  const [x0, y0, x1, y1] = keptBox(quadBounds(quad), width, height)
  const dst = blank(x1 - x0, y1 - y0)
  placePixels(dst, whole.pixels, quad.map(([x, y]) => [x - x0, y - y0]) as Quad)
  // a mask's corners the turn uncovers are white, as its canvas part's are
  if (fill)
    for (let i = 0; i < dst.data.length; i += 4) {
      const a = dst.data[i + 3]! / 255
      for (let c = 0; c < 3; c++) dst.data[i + c] = dst.data[i + c]! * a + 255 * (1 - a)
      dst.data[i + 3] = 255
    }
  return splitWhole({ x: x0, y: y0, pixels: dst }, width, height, fill)
}

/**
 * what `below` keeps outside the canvas once `top` is merged into it: the two outsides, `top`
 * drawn Normal at its opacity through its mask (its blend mode acts on the canvas part only)
 */
function mergedOutside(below: Layer, top: Layer): Outside | undefined {
  if (!top.outside || !top.visible) return below.outside
  const { width, height } = below.pixels
  const box = keptBox(union(wholeBox(below), wholeBox(top)), width, height)
  const whole = wholeLayer(below, 0, box)
  const upper = wholeLayer(top, 0, box).pixels
  // the upper layer's mask hides past the edge too (white where it keeps nothing there)
  const mask = top.mask?.visible && top.mask.outside ? wholeLayer(top.mask, 255, box).pixels : null
  if (mask)
    for (let i = 3; i < upper.data.length; i += 4)
      upper.data[i] = (upper.data[i]! * mask.data[i - 3]!) / 255
  over(whole.pixels, upper, top.opacity)
  return splitWhole(whole, width, height).outside
}

/** merging `top` down also merges the pixels outside the canvas, in `edit` of `below` */
export function mergeOutside(edit: TileEdit, below: Layer, top: Layer): void {
  withOutside(edit, below, mergedOutside(below, top))
}

/** a move that takes the whole layer: it has pixels outside the canvas, or `quad` leaves the canvas */
export const reachesOut = (layer: Holder, q: Quad): boolean =>
  !!layer.outside ||
  q.some(([x, y]) => x < 0 || y < 0 || x > layer.pixels.width || y > layer.pixels.height)

/**
 * `box`'s selected pixels of `layer` moved onto `quad` inside `edit` (all of the layer touched
 * already), its outside too, as the Move tool commits them (the AI's move, transform, Align and
 * Flip); returns the moved selection, or null when the layer stays where it is, as all of it
 * would land past what a layer keeps
 */
export function moveInEdit(
  edit: TileEdit,
  layer: Layer,
  mask: Uint8Array | null,
  box: Box,
  quad: Quad,
): Uint8Array | null {
  const p = layer.pixels
  if (!reachesOut(layer, quad))
    return transformPixels(p, mask, box, quad) ?? new Uint8Array(p.width * p.height)
  const r = transformWhole(
    p,
    new Uint8ClampedArray(p.data),
    layer.outside,
    mask,
    box,
    quad,
    false,
    false,
  )
  if (!r) return null
  withOutside(edit, layer, r.outside)
  return r.moved
}

const seen = ({ data }: Pixels) => {
  for (let i = 3; i < data.length; i += 4) if (data[i]) return true
  return false
}
/** whether a layer has a visible pixel, its outside included */
const holdsAny = ({ pixels, outside }: Holder) =>
  seen(pixels) || (!!outside && seen(outside.pixels))

/**
 * The Move tool's transform of a layer that reaches past the canvas (it has an outside, or the
 * frame leaves the canvas): the selected pixels (the whole box without a selection) of the
 * layer made of `base` (its canvas pixels before the move) and `outside` move from `box` onto
 * `quad`. Writes the canvas part into `p`; returns the new outside and the moved selection, or
 * null, nothing written, when no pixel of the layer would be kept.
 */
function transformWhole(
  p: Pixels,
  base: Uint8ClampedArray,
  outside: Outside | undefined,
  mask: Uint8Array | null,
  box: Box,
  quad: Quad,
  copy: boolean,
  nearest: boolean,
  fill: Fill = 0,
): { outside?: Outside | undefined; moved: Uint8Array } | null {
  const { width, height } = p
  const before = { pixels: { width, height, data: base }, ...(outside ? { outside } : {}) }
  const landed = (whole: Whole, moved: Uint8Array) => {
    const split = splitWhole(whole, width, height, fill)
    if (!holdsAny(split) && holdsAny(before)) return null
    p.data.set(split.pixels.data)
    return { ...(split.outside ? { outside: split.outside } : {}), moved }
  }
  const to = quadBounds(quad)
  const [dx, dy] = [quad[0][0] - box[0], quad[0][1] - box[1]]
  // a layer moved by whole pixels is copied: what sampling gives, at a fraction of its time
  if (
    !mask &&
    !fill &&
    Number.isInteger(dx) &&
    Number.isInteger(dy) &&
    quad.every(([x, y], i) => x === boxQuad(box)[i]![0] + dx && y === boxQuad(box)[i]![1] + dy)
  ) {
    const [x0, y0, x1, y1] = keptBox(to, width, height)
    const { pixels } = wholeLayer(before, fill, [x0 - dx, y0 - dy, x1 - dx, y1 - dy])
    return landed({ x: x0, y: y0, pixels }, new Uint8Array(width * height))
  }
  if (!mask && !fill) {
    // `box` holds all the layer has: nothing stays behind it, so the box alone is read
    const lifted = wholeLayer(before, fill, box).pixels
    const [x0, y0, x1, y1] = keptBox(to, width, height)
    const pixels = blank(x1 - x0, y1 - y0)
    placePixels(
      pixels,
      lifted,
      quad.map(([x, y]) => [x - x0, y - y0]) as Quad,
      undefined,
      undefined,
      nearest,
    )
    return landed({ x: x0, y: y0, pixels }, new Uint8Array(width * height))
  }
  const from = wholeLayer(before, fill)
  let wideMask: Uint8Array | null = null
  if (mask) {
    wideMask = new Uint8Array(from.pixels.width * from.pixels.height)
    for (let y = 0; y < height; y++)
      wideMask.set(
        mask.subarray(y * width, (y + 1) * width),
        (y - from.y) * from.pixels.width - from.x,
      )
  }
  // lifted from the uncut layer: only where the pixels land is cut to what a layer keeps
  const { lifted, liftedMask } = liftPixels(
    from.pixels,
    wideMask,
    [box[0] - from.x, box[1] - from.y, box[2] - from.x, box[3] - from.y],
    copy,
  )
  const work = keptBox(union(wholeBox(before), to), width, height)
  const whole: Whole = {
    x: work[0],
    y: work[1],
    pixels: filled(work[2] - work[0], work[3] - work[1], fill),
  }
  copyOver(whole.pixels, whole.x, whole.y, from.pixels, from.x, from.y)
  const w = whole.pixels.width
  const movedWide = placePixels(
    whole.pixels,
    lifted,
    quad.map(([x, y]) => [x - whole.x, y - whole.y]) as Quad,
    liftedMask,
    undefined,
    nearest,
  )
  // none without a selection
  const moved = new Uint8Array(width * height)
  if (movedWide)
    for (let y = 0; y < height; y++)
      moved.set(
        movedWide.subarray((y - whole.y) * w - whole.x, (y - whole.y) * w - whole.x + width),
        y * width,
      )
  return landed(whole, moved)
}

/** what the Move tool moves (the editor's `moving`): its layer, the layer's pixels before the move, and the frame */
interface Moving {
  layer: Layer
  base: Uint8ClampedArray
  mask: Uint8Array | null
  box: Box
  copy: boolean
  outside?: Outside | undefined
  /** no pixel of the layer would be kept at the frame: it stays, and the commit cancels */
  stays?: boolean
}

/**
 * The Move tool's frame `quad` drawn into the layer when the layer or the frame reaches past
 * the canvas; what lands outside waits in `moving.outside` for the commit. Null: all of it
 * stays on the canvas.
 */
export function movedOut(
  doc: PictureDoc,
  moving: Moving,
  quad: Quad,
  nearest: boolean,
): Uint8Array | null {
  delete moving.outside
  delete moving.stays
  const { layer, base, mask, box, copy } = moving
  const { width, height } = layer.pixels
  if (!reachesOut(layer, quad)) return null
  const fill = fillOf(doc, layer)
  const made = transformWhole(
    layer.pixels,
    base,
    layer.outside,
    mask,
    box,
    quad,
    copy,
    nearest,
    fill,
  )
  if (!made) {
    moving.stays = true
    return mask ?? new Uint8Array(width * height)
  }
  if (made.outside) moving.outside = made.outside
  return made.moved
}

beyond.code = { contentBounds, mergeOutside, movedOut, withOutside }
