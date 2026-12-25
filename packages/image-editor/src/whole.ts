// SPDX-License-Identifier: Apache-2.0
// A layer and what it keeps outside the canvas, put together and split again
// (docs/spec/image-editor.md, Pixels outside the canvas). Apart from outside.ts, whose chunk
// imports the editor: the shell loads the `.gladimage` reader, which needs only this.
import { blank, type Pixels } from './pixels'
import type { Box } from './transform'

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
export interface Whole {
  x: number
  y: number
  pixels: Pixels
}

export type Holder = { pixels: Pixels; outside?: Outside | undefined }

/** what an empty pixel is: transparent on a layer, white on a mask (where it shows the layer) */
export type Fill = 0 | 255

export const filled = (w: number, h: number, fill: Fill): Pixels => {
  const p = blank(w, h)
  if (fill) p.data.fill(fill)
  return p
}

/** copies the part of `src` (at sx, sy) that overlaps `dst` (at dx, dy), both in canvas pixels */
export function copyOver(
  dst: Pixels,
  dx: number,
  dy: number,
  src: Pixels,
  sx: number,
  sy: number,
): void {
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

export const union = (a: Box, b: Box): Box => [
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

/** the box a layer covers in canvas pixels: the canvas and its outside */
export function wholeBox(layer: Holder): Box {
  const { width, height } = layer.pixels
  const o = layer.outside
  return o
    ? union([0, 0, width, height], [o.x, o.y, o.x + o.pixels.width, o.y + o.pixels.height])
    : [0, 0, width, height]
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
