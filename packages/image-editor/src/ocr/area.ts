// SPDX-License-Identifier: Apache-2.0
// What Recognize text reads (docs/spec/image-editor.md, Recognize text): the visible picture in
// the selection's box, or the whole picture, laid on white, with what lies outside the
// selection's mask white too.
import type { PictureDoc } from '../doc'
import type { Pixels } from '../pixels'
import { bounds } from '../selection'

export type Box = [number, number, number, number]

interface OcrArea {
  /** the area in picture pixels, [x0, y0, x1, y1) */
  box: Box
  /** the area as it is read: opaque, the size of the box */
  pixels: Pixels
  /** true when the area is the selection's box */
  selection: boolean
}

/** whether the picture is mostly transparent somewhere in `box` */
export function seeThrough({ data, width, height }: Pixels, [x0, y0, x1, y1]: Box): boolean {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++)
      if (data[(y * width + x) * 4 + 3]! < 128) return true
  return false
}

/** lays `pixels` on white, in place */
export function layOnWhite(pixels: Pixels): Pixels {
  const d = pixels.data
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]! / 255
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c]! * a + 255 * (1 - a))
    d[i + 3] = 255
  }
  return pixels
}

/** the area to read, as the canvas shows it, on white */
export function ocrArea(doc: PictureDoc): OcrArea {
  const mask = doc.selection
  // an empty selection has no box
  const selected = mask && bounds(mask, doc.width, doc.height)
  const box: Box = selected ?? [0, 0, doc.width, doc.height]
  const pixels = doc.flattenBox(box)
  if (selected)
    for (let y = box[1], i = 3; y < box[3]; y++)
      for (let x = box[0]; x < box[2]; x++, i += 4)
        pixels.data[i]! *= mask[y * doc.width + x]! / 255
  return { box, pixels: layOnWhite(pixels), selection: !!selected }
}
