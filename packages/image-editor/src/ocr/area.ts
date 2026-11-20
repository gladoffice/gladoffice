// SPDX-License-Identifier: Apache-2.0
// What Recognise text reads (docs/spec/image-editor.md, Recognise text): the visible picture in
// the selection's box, or the whole picture, laid on white, with what lies outside the
// selection's mask white too.
import type { PictureDoc } from '../doc'
import type { Pixels } from '../pixels'
import { bounds } from '../selection'

export type Box = [number, number, number, number]

export interface OcrArea {
  /** the area in picture pixels, [x0, y0, x1, y1) */
  box: Box
  /** the area as it is read: opaque, the size of the box */
  pixels: Pixels
  /** true when the area is the selection's box */
  selection: boolean
}

/** the selection's box, or the whole picture when there is no selection (or it is empty) */
export function areaBox(doc: PictureDoc): { box: Box; selection: boolean } {
  const box = doc.selection && bounds(doc.selection, doc.width, doc.height)
  return box ? { box, selection: true } : { box: [0, 0, doc.width, doc.height], selection: false }
}

/** the area to read, as the canvas shows it, on white */
export function ocrArea(doc: PictureDoc): OcrArea {
  const { box, selection } = areaBox(doc)
  const pixels = doc.flattenBox(box)
  const d = pixels.data
  const mask = selection ? doc.selection : null
  const [x0, y0] = box
  for (let y = 0, i = 0; y < pixels.height; y++)
    for (let x = 0; x < pixels.width; x++, i += 4) {
      const a = (d[i + 3]! / 255) * (mask ? mask[(y0 + y) * doc.width + x0 + x]! / 255 : 1)
      for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c]! * a + 255 * (1 - a))
      d[i + 3] = 255
    }
  return { box, pixels, selection }
}
