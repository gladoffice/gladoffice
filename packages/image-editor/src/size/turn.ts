// SPDX-License-Identifier: Apache-2.0
// Rotate and flip the image (docs/spec/image-editor.md, Rotate and flip the image): every
// layer, every mask and the selection turned or mirrored by whole pixels, as one undo step
// through the step that changes the picture's size. The Image menu and the AI's ops share it.
import type { PictureDoc } from '../doc'
import type { Key } from '../i18n'
import type { Pixels } from '../pixels'
import type { Affine } from '../text/affine'
import { splitWhole, wholeLayer } from '../whole'
import { resizeMapped } from './map-texts'

export type Turn = 'left' | 'right' | 'half' | 'flipH' | 'flipV'

const LABELS: Record<Turn, Key> = {
  left: 'rotateLeft',
  right: 'rotateRight',
  half: 'rotate180',
  flipH: 'flipH',
  flipV: 'flipV',
}

/**
 * `src` (one element a pixel, `width` × `height`) turned into `out`. The source index of the
 * result's pixel (x, y) is `start + x · dx + y · dy`, the inverse of `turn`.
 */
function turnInto<T extends Uint8Array | Uint32Array>(
  src: T,
  out: T,
  width: number,
  height: number,
  turn: Turn,
): T {
  const side = turn === 'left' || turn === 'right'
  const w = side ? height : width
  const h = side ? width : height
  const [start, dx, dy] = {
    right: [(height - 1) * width, -width, 1],
    left: [width - 1, width, -1],
    half: [width * height - 1, -1, -width],
    flipH: [width - 1, -1, width],
    flipV: [(height - 1) * width, 1, -width],
  }[turn]
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0, s = start! + y * dy!; x < w; x++, s += dx!) out[i++] = src[s]!
  return out
}

/** a picture turned or mirrored (a 90° turn swaps its sides) */
export function turnPixels(p: Pixels, turn: Turn): Pixels {
  const side = turn === 'left' || turn === 'right'
  const data = new Uint8ClampedArray(p.data.length)
  const words = (a: Uint8ClampedArray) =>
    a.byteOffset % 4
      ? new Uint32Array(new Uint8ClampedArray(a).buffer)
      : new Uint32Array(a.buffer, a.byteOffset, a.length / 4)
  turnInto(words(p.data), words(data), p.width, p.height, turn)
  return side
    ? { width: p.height, height: p.width, data }
    : { width: p.width, height: p.height, data }
}

/** every layer and mask of `doc` (and its selection) turned or mirrored, as one undo step named `label` */
export function turnImage(doc: PictureDoc, turn: Turn, label: Key = LABELS[turn]): void {
  const side = turn === 'left' || turn === 'right'
  const { width: w, height: h } = doc
  const selection =
    doc.selection && turnInto(doc.selection, new Uint8Array(doc.selection.length), w, h, turn)
  const masks = new Set(doc.layers.flatMap((l) => (l.mask ? [l.mask] : [])))
  const [nw, nh] = side ? [h, w] : [w, h]
  const maps: Record<Turn, Affine> = {
    right: [0, 1, -1, 0, h, 0],
    left: [0, -1, 1, 0, 0, w],
    half: [-1, 0, 0, -1, w, h],
    flipH: [-1, 0, 0, 1, w, 0],
    flipV: [1, 0, 0, -1, 0, h],
  }
  resizeMapped(
    doc,
    nw,
    nh,
    (p, layer) => {
      if (!layer.outside) return turnPixels(p, turn)
      // the layer with its pixels outside the canvas, turned about the canvas
      const fill = masks.has(layer) ? 255 : 0
      const { x, y, pixels } = wholeLayer(layer, fill)
      const [W, H] = [pixels.width, pixels.height]
      const at = {
        right: [h - y - H, x],
        left: [y, w - x - W],
        half: [w - x - W, h - y - H],
        flipH: [w - x - W, y],
        flipV: [x, h - y - H],
      }[turn]
      return splitWhole({ x: at[0]!, y: at[1]!, pixels: turnPixels(pixels, turn) }, nw, nh, fill)
    },
    label,
    maps[turn],
    selection,
  )
}
