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

/** the largest picture any engine edits (src/doc.ts, editorLimits) */
export const LARGEST = { side: 8192, area: 50_000_000 }
/** the largest box a layer covers, the canvas included: the same on every device, as a file moves between them */
export const LARGEST_LAYER = { side: 2 * LARGEST.side, area: 2 * LARGEST.area }

/** a layer's pixels outside the canvas: a box at (x, y) in canvas pixels; its canvas part is unused */
export interface Outside {
  readonly x: number
  readonly y: number
  readonly pixels: Pixels
}

/** a layer put together: its pixels on a buffer whose top-left corner is (x, y) on the canvas */
interface Whole {
  x: number
  y: number
  pixels: Pixels
}

type Holder = { pixels: Pixels; outside?: Outside | undefined }

/** what an empty pixel is: transparent on a layer, white on a mask (where it shows the layer) */
export type Fill = 0 | 255

const filled = (w: number, h: number, fill: Fill): Pixels => {
  const p = blank(w, h)
  if (fill) p.data.fill(fill)
  return p
}

/** copies the part of `src` (at sx, sy) that overlaps `dst` (at dx, dy), both in canvas pixels */
function copyOver(dst: Pixels, dx: number, dy: number, src: Pixels, sx: number, sy: number): void {
  const x0 = Math.max(dx, sx)
  const y0 = Math.max(dy, sy)
  const x1 = Math.min(dx + dst.width, sx + src.width)
  const y1 = Math.min(dy + dst.height, sy + src.height)
  if (x1 <= x0) return
  for (let y = y0; y < y1; y++) {
    const from = ((y - sy) * src.width + (x0 - sx)) * 4
    dst.data.set(
      src.data.subarray(from, from + (x1 - x0) * 4),
      ((y - dy) * dst.width + (x0 - dx)) * 4,
    )
  }
}

const union = (a: Box, b: Box): Box => [
  Math.min(a[0], b[0]),
  Math.min(a[1], b[1]),
  Math.max(a[2], b[2]),
  Math.max(a[3], b[3]),
]

/** the largest whole number up to `most` that `fits`, as every smaller one does; 0 when none does */
function largest(most: number, fits: (n: number) => boolean): number {
  let [lo, hi] = [0, most]
  while (lo < hi) {
    const n = Math.ceil((lo + hi) / 2)
    if (fits(n)) lo = n
    else hi = n - 1
  }
  return lo
}

/**
 * The one rule for how far a layer reaches past its canvas: the box round the canvas and `box`,
 * whole while it is within `most`, else cut from the sides farthest from the canvas. Every
 * step that sets an outside, and every reader, goes through it (`splitWhole`), so what the
 * editor holds opens again as it was.
 */
export function keptBox(box: Box, width: number, height: number, most = LARGEST_LAYER): Box {
  // how far the box goes past each edge, an axis held to the side first, then both to the area
  const past = (n: number) => Math.min(most.side, Math.max(0, n))
  const along = (size: number, before: number, after: number) => {
    const reach = (r: number) => size + Math.min(r, before) + Math.min(r, after)
    const r = largest(Math.max(before, after), (n) => reach(n) <= most.side)
    return [Math.min(r, before), Math.min(r, after)] as const
  }
  const [l, r] = along(width, past(-box[0]), past(box[2] - width))
  const [t, b] = along(height, past(-box[1]), past(box[3] - height))
  const at = (n: number) => [l, t, r, b].map((side) => Math.min(n, side)) as Box
  const n = largest(Math.max(l, t, r, b), (n) => {
    const [l, t, r, b] = at(n)
    return (width + l + r) * (height + t + b) <= most.area
  })
  const cut = at(n)
  return [0 - cut[0], 0 - cut[1], width + cut[2], height + cut[3]]
}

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

/** the box a layer covers in canvas pixels: the canvas and its outside */
export function wholeBox(layer: Holder): Box {
  const { width, height } = layer.pixels
  const o = layer.outside
  return o
    ? union([0, 0, width, height], [o.x, o.y, o.x + o.pixels.width, o.y + o.pixels.height])
    : [0, 0, width, height]
}

/** the layer's whole box with its top-left corner on a `grid` laid from the canvas's (a filter's cells) */
function gridBox(layer: Holder, grid = 1): Box {
  const [x0, y0, x1, y1] = wholeBox(layer)
  return [Math.floor(x0 / grid) * grid, Math.floor(y0 / grid) * grid, x1, y1]
}

/** the layer as one buffer covering `box` (its whole box by default) */
export function wholeLayer(layer: Holder, fill: Fill = 0, box = wholeBox(layer)): Whole {
  const pixels = filled(box[2] - box[0], box[3] - box[1], fill)
  const o = layer.outside
  if (o) copyOver(pixels, box[0], box[1], o.pixels, o.x, o.y)
  copyOver(pixels, box[0], box[1], layer.pixels, 0, 0)
  return { x: box[0], y: box[1], pixels }
}

/** whether the pixel at byte `i` holds something: alpha on a layer, a grey that is not white on a mask */
const holds = (d: Uint8ClampedArray, i: number, fill: Fill) =>
  fill ? d[i]! !== 255 : d[i + 3]! !== 0

/**
 * `whole` cut to a `width` × `height` canvas: the canvas part, and what lies outside it within
 * `keptBox`, kept only as far as it holds something (none when nothing does)
 */
export function splitWhole(
  whole: Whole,
  width: number,
  height: number,
  fill: Fill = 0,
): { pixels: Pixels; outside?: Outside | undefined } {
  const pixels = filled(width, height, fill)
  copyOver(pixels, 0, 0, whole.pixels, whole.x, whole.y)
  const p = whole.pixels
  const reach = keptBox([whole.x, whole.y, whole.x + p.width, whole.y + p.height], width, height)
  const rx0 = Math.max(whole.x, reach[0])
  const ry0 = Math.max(whole.y, reach[1])
  const rx1 = Math.min(whole.x + p.width, reach[2])
  const ry1 = Math.min(whole.y + p.height, reach[3])
  let [x0, y0, x1, y1] = [rx1, ry1, rx0, ry0]
  for (let y = ry0; y < ry1; y++) {
    const inRows = y >= 0 && y < height
    for (let x = rx0; x < rx1; x++) {
      if (inRows && x >= 0 && x < width) {
        x = width - 1
        continue
      }
      if (!holds(p.data, ((y - whole.y) * p.width + (x - whole.x)) * 4, fill)) continue
      if (x < x0) x0 = x
      if (x >= x1) x1 = x + 1
      if (y < y0) y0 = y
      if (y >= y1) y1 = y + 1
    }
  }
  if (x1 <= x0) return { pixels }
  const out = filled(x1 - x0, y1 - y0, fill)
  copyOver(out, x0, y0, p, whole.x, whole.y)
  // the canvas part is the layer's own pixels: none of it kept twice
  const cx0 = Math.max(0, x0)
  const cx1 = Math.min(width, x1)
  if (cx1 > cx0)
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++)
      out.data.fill(
        fill,
        ((y - y0) * out.width + cx0 - x0) * 4,
        ((y - y0) * out.width + cx1 - x0) * 4,
      )
  return { pixels, outside: { x: x0, y: y0, pixels: out } }
}

/** the box round a layer's content (alpha above 0) in canvas pixels, its outside included, or null */
export function contentBounds(layer: Holder): Box | null {
  const boxes = [
    { x: 0, y: 0, p: layer.pixels },
    ...(layer.outside ? [{ ...layer.outside, p: layer.outside.pixels }] : []),
  ]
  let found: Box | null = null
  for (const { x: ox, y: oy, p } of boxes) {
    let [x0, y0, x1, y1] = [p.width, p.height, 0, 0]
    for (let y = 0; y < p.height; y++)
      for (let x = 0, i = y * p.width * 4 + 3; x < p.width; x++, i += 4)
        if (p.data[i]) {
          if (x < x0) x0 = x
          if (x >= x1) x1 = x + 1
          if (y < y0) y0 = y
          if (y >= y1) y1 = y + 1
        }
    if (x1 > x0) {
      const b: Box = [x0 + ox, y0 + oy, x1 + ox, y1 + oy]
      found = found ? union(found, b) : b
    }
  }
  return found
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
        holds: [
          ...(step.holds ?? []),
          ...[before, after].flatMap((o) => (o ? [o.pixels.data.buffer] : [])),
        ],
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
    if (!contentBounds(split) && contentBounds(before)) return null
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
  // without a selection `box` holds all the layer has, so where it was takes no room
  const rest = mask || fill ? union(wholeBox(before), to) : to
  const work = keptBox(rest, width, height)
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
