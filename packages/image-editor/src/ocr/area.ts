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

/** the selection's box, or the whole picture when there is no selection (or it is empty) */
function areaBox(doc: PictureDoc): { box: Box; selection: boolean } {
  const box = doc.selection && bounds(doc.selection, doc.width, doc.height)
  return box ? { box, selection: true } : { box: [0, 0, doc.width, doc.height], selection: false }
}

/** whether the picture is mostly transparent somewhere in `box` */
export function seeThrough({ data, width, height }: Pixels, [x0, y0, x1, y1]: Box): boolean {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++)
      if (data[(y * width + x) * 4 + 3]! < 128) return true
  return false
}

/** lays `pixels` on white, in place; `shown` gives the share of a pixel that counts, 0–1 */
export function layOnWhite(pixels: Pixels, shown?: (x: number, y: number) => number): Pixels {
  const d = pixels.data
  for (let y = 0, i = 0; y < pixels.height; y++)
    for (let x = 0; x < pixels.width; x++, i += 4) {
      const a = (d[i + 3]! / 255) * (shown ? shown(x, y) : 1)
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c]! * a + 255 * (1 - a))
      d[i + 3] = 255
    }
  return pixels
}

/** the area to read, as the canvas shows it, on white */
export function ocrArea(doc: PictureDoc): OcrArea {
  const { box, selection } = areaBox(doc)
  const mask = selection ? doc.selection : null
  const [x0, y0] = box
  const pixels = layOnWhite(
    doc.flattenBox(box),
    mask ? (x, y) => mask[(y0 + y) * doc.width + x0 + x]! / 255 : undefined,
  )
  return { box, pixels, selection }
}
