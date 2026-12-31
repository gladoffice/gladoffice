// SPDX-License-Identifier: Apache-2.0
// Rotate by angle (docs/spec/image-editor.md, Rotate and flip the image › Rotate by angle…):
// every layer and mask turned about the canvas centre onto a canvas grown to the turned
// image's bounding box, resampled once by the free transform's homography; a multiple of 90°
// takes the lossless turn. One undo step through `resize` (doc-steps.ts).
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import { blank, type Pixels } from '../pixels'
import { placedWhole, wholeBox } from '../outside'
import { place } from '../size/canvas'
import { resizeMapped } from '../size/map-texts'
import { turnImage, type Turn } from '../size/turn'
import { turnAbout } from '../text/affine'
import { boxQuad, rotate, transformPixels, type Box, type Quad } from '../transform'

/** the angle in degrees brought into (−180°, 180°] */
export const normal = (degrees: number) => {
  const a = ((degrees % 360) + 360) % 360
  return a > 180 ? a - 360 : a
}

/** the lossless turn for a multiple of 90° (0°: none) */
const TURNS: Record<number, Turn> = { 90: 'right', [-90]: 'left', 180: 'half' }

/** the canvas that holds a `width` × `height` picture turned by `degrees`: its bounding box in whole pixels */
export function rotatedSize(width: number, height: number, degrees: number): [number, number] {
  const r = (normal(degrees) * Math.PI) / 180
  const cos = Math.abs(Math.cos(r))
  const sin = Math.abs(Math.sin(r))
  // float noise (cos 90° is 6e-17) never adds a pixel
  const side = (n: number) => Math.max(1, Math.ceil(n - 1e-6))
  return [side(width * cos + height * sin), side(width * sin + height * cos)]
}

/**
 * `p` turned by `degrees` (clockwise) onto a `width` × `height` canvas about both centres; the
 * new corners transparent, or white (`white`, a mask). The free transform's sampler needs the
 * picture inside its buffer, so it works on a canvas large enough for both and is cut after.
 */
function turned(p: Pixels, degrees: number, width: number, height: number, white: boolean): Pixels {
  const bw = Math.max(width, p.width)
  const bh = Math.max(height, p.height)
  const dx = Math.floor((bw - p.width) / 2)
  const dy = Math.floor((bh - p.height) / 2)
  const ox = Math.floor((bw - width) / 2)
  const oy = Math.floor((bh - height) / 2)
  const work = place(p, bw, bh, dx, dy, 0)
  const box: Box = [dx, dy, dx + p.width, dy + p.height]
  // turned about the picture's centre, then moved onto the canvas's centre
  const shift = [
    ox + width / 2 - (dx + p.width / 2),
    oy + height / 2 - (dy + p.height / 2),
  ] as const
  const quad = rotate(boxQuad(box), degrees).map(([x, y]) => [x + shift[0], y + shift[1]]) as Quad
  transformPixels(work, null, box, quad)
  if (white)
    for (let i = 0; i < work.data.length; i += 4) {
      const a = work.data[i + 3]! / 255
      for (let c = 0; c < 3; c++) work.data[i + c] = work.data[i + c]! * a + 255 * (1 - a)
      work.data[i + 3] = 255
    }
  return place(work, width, height, -ox, -oy, white ? 255 : 0)
}

/**
 * every layer and mask of `doc` (and its selection) turned by `degrees` (clockwise; negative:
 * counter-clockwise) as one undo step named `label`; 0° (or 360°) records nothing
 */
export function rotateByAngle(doc: PictureDoc, degrees: number, label: Key): void {
  const a = normal(degrees)
  if (a === 0) return
  const turn = TURNS[a]
  if (turn) return turnImage(doc, turn, label)
  const [width, height] = rotatedSize(doc.width, doc.height, a)
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask.pixels] : [])))
  let selection: Uint8Array | null = null
  if (doc.selection) {
    // the selection as a picture's alpha, turned as a layer is
    const lifted = blank(doc.width, doc.height)
    doc.selection.forEach((v, i) => (lifted.data[i * 4 + 3] = v))
    const moved = turned(lifted, a, width, height, false)
    selection = new Uint8Array(width * height).map((_, i) => moved.data[i * 4 + 3]!)
    if (!selection.some(Boolean)) selection = null
  }
  const { width: w, height: h } = doc
  resizeMapped(
    doc,
    width,
    height,
    (p, layer) => {
      const white = masks.has(p)
      if (!layer.outside) return turned(p, a, width, height, white)
      // the whole layer turns once about the same centre (Pixels outside the canvas)
      const quad = rotate(boxQuad(wholeBox(layer)), a, [w / 2, h / 2]).map(([x, y]) => [
        x + (width - w) / 2,
        y + (height - h) / 2,
      ]) as Quad
      return placedWhole(layer, quad, width, height, white ? 255 : 0)
    },
    label,
    turnAbout(a, [w, h], [width, height]),
    selection,
  )
}
