// SPDX-License-Identifier: Apache-2.0
// Canvas size (docs/spec/image-editor.md, Start card and canvas size): the canvas cut or
// extended about an anchor, nothing scaled; the new area transparent on the layers and white
// on the masks; one undo step.
import type { PictureDoc } from '../doc'
import { blank, type Pixels } from '../pixels'
import { translate } from '../text/affine'
import { resizeMapped } from './map-texts'

/** the anchor: 0–8, row by row from the top left (4: the centre) */
export type Anchor = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

/** where the old picture's top-left corner lands on the new canvas */
function anchorOffset(
  width: number,
  height: number,
  newWidth: number,
  newHeight: number,
  anchor: Anchor,
): [number, number] {
  const ax = anchor % 3
  const ay = Math.floor(anchor / 3)
  return [Math.floor(((newWidth - width) * ax) / 2), Math.floor(((newHeight - height) * ay) / 2)]
}

/** `p` placed at (dx, dy) on a new w × h buffer filled with `fill` (a byte, or an RGBA colour) */
export function place(
  p: Pixels,
  w: number,
  h: number,
  dx: number,
  dy: number,
  fill: number | readonly number[],
): Pixels {
  const out = blank(w, h)
  if (typeof fill !== 'number') for (let i = 0; i < out.data.length; i += 4) out.data.set(fill, i)
  else if (fill) out.data.fill(fill)
  const x0 = Math.max(0, dx)
  const x1 = Math.min(w, dx + p.width)
  if (x1 <= x0) return out
  for (let y = Math.max(0, dy); y < Math.min(h, dy + p.height); y++) {
    const from = ((y - dy) * p.width + (x0 - dx)) * 4
    out.data.set(p.data.subarray(from, from + (x1 - x0) * 4), (y * w + x0) * 4)
  }
  return out
}

/**
 * the canvas made `width` × `height` about `anchor`, as one undo step; the same size changes
 * nothing. `fill` ([r, g, b]): the new area of the bottom pixel layer takes that colour
 * (the agent's canvasSize; the dialog leaves it transparent).
 */
export function canvasSize(
  doc: PictureDoc,
  width: number,
  height: number,
  anchor: Anchor,
  fill?: readonly number[],
): void {
  if (width === doc.width && height === doc.height) return
  const [dx, dy] = anchorOffset(doc.width, doc.height, width, height, anchor)
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask.pixels] : [])))
  let selection: Uint8Array | null = null
  if (doc.selection) {
    selection = new Uint8Array(width * height)
    for (let y = Math.max(0, dy); y < Math.min(height, dy + doc.height); y++)
      for (let x = Math.max(0, dx); x < Math.min(width, dx + doc.width); x++)
        selection[y * width + x] = doc.selection[(y - dy) * doc.width + (x - dx)]!
    if (!selection.some(Boolean)) selection = null
  }
  const bottom = doc.layers.find((l) => !l.kind)?.pixels
  const filled = fill ? [fill[0]!, fill[1]!, fill[2]!, 255] : 0
  const placed = (p: Pixels) =>
    place(p, width, height, dx, dy, masks.has(p) ? 255 : p === bottom ? filled : 0)
  resizeMapped(doc, width, height, placed, 'canvasSize', translate(dx, dy), selection)
}
