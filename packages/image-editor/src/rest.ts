// SPDX-License-Identifier: Apache-2.0
// Layers at rest (docs/spec/image-editor.md, Beyond 8 bits and 50 megapixels › Layers at rest): a
// layer nobody works on keeps only the box that holds something. Its `Pixels` stays the same
// object and its `data` is made whole again the first time something reads it, so a tool that
// knows nothing of this works as before; the readers that need not wake it ask `partIn`.
import { blank, resting, type Pixels, type Rest } from './pixels'

function sleep(p: Pixels, x: number, y: number, part: Pixels): Pixels {
  const { width, height } = p
  const become = (data: Uint8ClampedArray) => {
    resting.delete(p)
    Object.defineProperty(p, 'data', {
      value: data,
      writable: true,
      enumerable: true,
      configurable: true,
    })
    return data
  }
  Object.defineProperty(p, 'data', {
    // its own and enumerable: a spread and a post to a worker read it as they read a plain one
    enumerable: true,
    configurable: true,
    get() {
      const { data } = blank(width, height)
      for (let row = 0; row < part.height; row++)
        data.set(
          part.data.subarray(row * part.width * 4, (row + 1) * part.width * 4),
          ((y + row) * width + x) * 4,
        )
      return become(data)
    },
    set: become,
  })
  resting.set(p, { x, y, pixels: part, again: () => atRest(width, height, x, y, part) })
  return p
}

/** a `width` × `height` layer that holds `part` at (x, y), wholly inside it, and nothing else; `part` is never written again */
export const atRest = (width: number, height: number, x: number, y: number, part: Pixels): Pixels =>
  sleep({ width, height } as Pixels, x, y, part)

/** the box of `p` outside which every byte is 0: a transparent pixel's hidden colour is kept */
function heldBox({ width, height, data }: Pixels): [number, number, number, number] {
  const words = new Uint32Array(data.buffer, data.byteOffset, width * height)
  const empty = (y: number, from = 0, to = width) => {
    for (let i = y * width + from, end = y * width + to; i < end; i++) if (words[i]) return false
    return true
  }
  let y0 = 0
  let y1 = height
  while (y0 < y1 && empty(y0)) y0++
  while (y1 > y0 && empty(y1 - 1)) y1--
  if (y0 === y1) return [0, 0, 0, 0]
  let x0 = width
  let x1 = 0
  for (let y = y0; y < y1; y++) {
    const row = y * width
    for (let x = 0; x < x0; x++) if (words[row + x]) x0 = x
    for (let x = width - 1; x >= x1; x--) if (words[row + x]) x1 = x + 1
  }
  return [x0, y0, x1, y1]
}

/**
 * Lets `p` rest where that frees a quarter of it or more; whether it did. Only while nothing
 * holds its `data` to write into: the array is dropped.
 */
export function rest(p: Pixels): boolean {
  // (a buffer that starts inside a word cannot be read by words)
  if (!p.width || resting.has(p) || p.data.byteOffset % 4) return false
  const [x0, y0, x1, y1] = heldBox(p)
  const [w, h] = [x1 - x0, y1 - y0]
  if (w * h > p.width * p.height * 0.75) return false
  const part = blank(w, h)
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * p.width + x0) * 4
    part.data.set(p.data.subarray(from, from + w * 4), y * w * 4)
  }
  sleep(p, x0, y0, part)
  return true
}

type Held = { pixels: Pixels }
type Packed = Pick<Pixels, 'width' | 'height'> & { rest: Omit<Rest, 'again'> }

/** `layers` as they cross to or from a worker: those at rest by their part alone */
export const packed = <L extends Held>(layers: readonly L[]): L[] =>
  layers.map((l) => {
    const { width, height } = l.pixels
    const r = resting.get(l.pixels)
    return r ? { ...l, pixels: { width, height, rest: { x: r.x, y: r.y, pixels: r.pixels } } } : l
  })

/** `packed` layers on the other side, at rest again */
export const unpacked = <L extends Held>(layers: readonly L[]): L[] =>
  layers.map((l) => {
    const { width, height, rest: r } = l.pixels as Pixels & Partial<Packed>
    return r ? { ...l, pixels: atRest(width, height, r.x, r.y, r.pixels) } : l
  })
