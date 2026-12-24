// SPDX-License-Identifier: Apache-2.0
// The canvas moved over the layers without scaling them (docs/spec/image-editor.md, Pixels
// outside the canvas): Canvas size, Crop, Fit canvas to content and Image › Reveal All. What
// the new canvas leaves out stays outside it, unless the step deletes cropped pixels.
import { MAX_AREA, MAX_SIDE, type PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { Layer } from '../pixels'
import {
  contentBounds,
  OUTSIDE_REACH,
  placedWhole,
  splitWhole,
  wholeBox,
  wholeLayer,
  type Fill,
} from '../outside'
import { cropPixels } from '../tools/select/crop-frame'
import { boxQuad, rotate, type Box, type Quad } from '../transform'

/**
 * A straightened crop (Crop's Straighten, the AI's crop with an angle): every layer turned by
 * `degrees` about the canvas centre and cut to `box`, as one undo step; what the box leaves
 * out, the layers' outside included, stays outside unless `deleteCropped`.
 */
export function cropTurned(
  doc: PictureDoc,
  [x0, y0, x1, y1]: Box,
  degrees: number,
  deleteCropped = false,
): void {
  const w = x1 - x0
  const h = y1 - y0
  const { width, height } = doc
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask] : [])))
  doc.resize(
    w,
    h,
    (p, layer: Layer) => {
      if (deleteCropped) return cropPixels(p, x0, y0, w, h, degrees)
      const quad = rotate(boxQuad(wholeBox(layer)), degrees, [width / 2, height / 2]).map(
        ([x, y]) => [x - x0, y - y0],
      ) as Quad
      const placed = placedWhole(layer, quad, w, h, masks.has(layer) ? 255 : 0)
      // a layer with pixels outside the canvas turns as a whole, so they can land in the frame
      if (layer.outside) return placed
      const pixels = cropPixels(p, x0, y0, w, h, degrees)
      return placed.outside ? { pixels, outside: placed.outside } : pixels
    },
    'crop',
  )
}

interface Reframe {
  /** drop what falls outside the new canvas (Crop's Delete cropped pixels) */
  deleteCropped?: boolean
  /** the selection is dropped instead of moved and cut with the canvas (Crop) */
  dropSelection?: boolean
  /** the colour [r, g, b] under the area the new canvas adds, on the bottom pixel layer (the agent's canvasSize) */
  fill?: readonly number[]
}

/** the selection moved and cut with the canvas; null when nothing of it is left */
function cutSelection(doc: PictureDoc, [x0, y0, x1, y1]: Box): Uint8Array | null {
  const sel = doc.selection
  if (!sel) return null
  const w = x1 - x0
  const out = new Uint8Array(w * (y1 - y0))
  for (let y = Math.max(0, y0); y < Math.min(y1, doc.height); y++)
    for (let x = Math.max(0, x0); x < Math.min(x1, doc.width); x++)
      out[(y - y0) * w + x - x0] = sel[y * doc.width + x]!
  return out.some(Boolean) ? out : null
}

/** the canvas made the box [x0, y0, x1, y1) of the old canvas, as one undo step named `label` */
export function reframe(doc: PictureDoc, box: Box, label: Key, options: Reframe = {}): void {
  const [x0, y0, x1, y1] = box
  const w = x1 - x0
  const h = y1 - y0
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask] : [])))
  const bottom = doc.layers.find((l) => !l.kind)
  const { width, height } = doc
  // the reach is measured from the old canvas too, so a smaller canvas never deletes what the
  // old one kept
  const r = OUTSIDE_REACH
  const reach: Box = [
    Math.min(-r, -x0 - r),
    Math.min(-r, -y0 - r),
    Math.max(w + r, width - x0 + r),
    Math.max(h + r, height - y0 + r),
  ]
  doc.resize(
    w,
    h,
    (p, layer: Layer) => {
      const fill: Fill = masks.has(layer) ? 255 : 0
      const whole = options.deleteCropped ? { x: 0, y: 0, pixels: p } : wholeLayer(layer, fill)
      const split = splitWhole({ ...whole, x: whole.x - x0, y: whole.y - y0 }, w, h, fill, reach)
      if (options.deleteCropped) delete split.outside
      if (options.fill && layer === bottom)
        under(split.pixels, [-x0, -y0, width - x0, height - y0], options.fill)
      return split
    },
    label,
    options.dropSelection ? null : cutSelection(doc, box),
  )
}

/** `colour` under every pixel outside `old` (the old canvas on the new one) */
function under(
  p: { width: number; height: number; data: Uint8ClampedArray },
  old: Box,
  colour: readonly number[],
) {
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++) {
      if (x >= old[0] && x < old[2] && y >= old[1] && y < old[3]) continue
      const i = (y * p.width + x) * 4
      const a = p.data[i + 3]! / 255
      for (let c = 0; c < 3; c++) p.data[i + c] = p.data[i + c]! * a + colour[c]! * (1 - a)
      p.data[i + 3] = 255
    }
}

/** the box round every pixel layer's content, outside the canvas included (hidden layers too), or null */
function layersBounds(doc: PictureDoc): Box | null {
  let found: Box | null = null
  for (const layer of doc.layers) {
    const b = layer.kind ? null : contentBounds(layer)
    if (b)
      found = found
        ? [
            Math.min(found[0], b[0]),
            Math.min(found[1], b[1]),
            Math.max(found[2], b[2]),
            Math.max(found[3], b[3]),
          ]
        : b
  }
  return found
}

/** one side [lo, hi) grown from the canvas side [0, size) no further than `most` in all */
function capSide(lo: number, hi: number, size: number, most: number): [number, number] {
  const room = Math.max(0, Math.min(MAX_SIDE, Math.floor(most)) - size)
  const before = Math.max(0, -lo)
  const after = Math.max(0, hi - size)
  if (before + after <= room) return [lo, hi]
  const b = Math.min(before, Math.max(Math.ceil(room / 2), room - after))
  return [-b, size + Math.min(after, room - b)]
}

/** the canvas grown to hold `b`, within the editor's largest side and area */
function revealed(doc: PictureDoc, b: Box): Box {
  const { width: w, height: h } = doc
  const [x0, x1] = capSide(Math.min(0, b[0]), Math.max(w, b[2]), w, MAX_AREA / h)
  const [y0, y1] = capSide(Math.min(0, b[1]), Math.max(h, b[3]), h, MAX_AREA / (x1 - x0))
  return [x0, y0, x1, y1]
}

/** Image › Reveal All: the canvas grown to hold every layer's content; false when nothing lies outside */
export function revealAll(doc: PictureDoc): boolean {
  const b = layersBounds(doc)
  if (!b) return false
  const box = revealed(doc, b)
  if (box[0] === 0 && box[1] === 0 && box[2] === doc.width && box[3] === doc.height) return false
  reframe(doc, box, 'revealAll')
  return true
}

/** the box round every layer's content, cut to what Reveal All may grow to (Fit canvas to content) */
export function fitBox(doc: PictureDoc): Box | null {
  const b = layersBounds(doc)
  if (!b) return null
  const r = revealed(doc, b)
  return [Math.max(b[0], r[0]), Math.max(b[1], r[1]), Math.min(b[2], r[2]), Math.min(b[3], r[3])]
}
