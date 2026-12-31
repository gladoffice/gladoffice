// SPDX-License-Identifier: Apache-2.0
// Words in a picture as ink coverage: a line set level and at a size to compare, the ground's
// and the ink's colour, the ink's edges (docs/spec/fonts.md, Identify a font).
import type { Box, Mask } from './raster'

/** RGBA pixels */
export interface Picture {
  data: Uint8ClampedArray
  width: number
  height: number
}
type Rgb = [number, number, number]

/** a line of text cut out of the picture, level and at most about twice `TALL` px high */
export interface Line {
  image: Picture
  words: Box[]
  /** the line's turn in the picture, degrees clockwise */
  angle: number
  /** picture pixels a pixel of `image` covers */
  scale: number
  /** a point of `image` in the picture */
  back(x: number, y: number): [number, number]
}

/** the height words are compared at: more shows no more of a font and takes longer */
const TALL = 48
/** the largest turn looked for, degrees: text turned further is not read at all */
const MOST_TURN = 8

const CHANNELS = [0, 1, 2] as const
const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]!
const hull = (boxes: readonly Box[]): Box => [
  Math.min(...boxes.map((b) => b[0])),
  Math.min(...boxes.map((b) => b[1])),
  Math.max(...boxes.map((b) => b[2])),
  Math.max(...boxes.map((b) => b[3])),
]
export const grown = (b: Box, by: number): Box => [b[0] - by, b[1] - by, b[2] + by, b[3] + by]

export interface Ink {
  mask: Mask
  ink: Rgb
  /** the mask's corner in the picture */
  x: number
  y: number
}

/** how far each pixel of `box` lies from the ground's colour (the box's edge) to the ink's */
export function inkOf(im: Picture, box: Box): Ink | null {
  const x = Math.max(0, Math.floor(box[0]))
  const y = Math.max(0, Math.floor(box[1]))
  const w = Math.min(im.width, Math.ceil(box[2])) - x
  const h = Math.min(im.height, Math.ceil(box[3])) - y
  if (w < 3 || h < 3) return null
  const at = (i: number, c: number) =>
    im.data[((y + Math.floor(i / w)) * im.width + x + (i % w)) * 4 + c]!
  const edge: number[] = []
  for (let i = 0; i < w; i++) edge.push(i, (h - 1) * w + i)
  for (let i = 0; i < h; i++) edge.push(i * w, i * w + w - 1)
  const ground = CHANNELS.map((c) => median(edge.map((i) => at(i, c)))) as Rgb
  // a large box is sampled: its colours show in some thousands of its pixels
  const every = Math.ceil((w * h) / 20_000)
  const far = Array.from({ length: Math.floor((w * h) / every) }, (_, n): [number, number] => [
    Math.hypot(...CHANNELS.map((c) => at(n * every, c) - ground[c]!)),
    n * every,
  ]).sort((a, b) => b[0] - a[0])
  const top = far.slice(0, Math.max(4, Math.round(far.length * 0.03)))
  const ink = CHANNELS.map((c) => median(top.map(([, i]) => at(i, c)))) as Rgb
  const v = ink.map((c, i) => c - ground[i]!)
  const length = v.reduce((sum, c) => sum + c * c, 0)
  // under 20 of 255 there is no telling ink from noise
  if (length < 400) return null
  const data = Float32Array.from({ length: w * h }, (_, i) =>
    Math.min(
      1,
      Math.max(
        0,
        CHANNELS.reduce<number>((s, c) => s + (at(i, c) - ground[c]!) * v[c]!, 0) / length,
      ),
    ),
  )
  return { mask: { data, width: w, height: h }, ink, x, y }
}

/**
 * marks in `to`, a mask of the whole picture, the ink of a line's `box` and a rim that holds its
 * soft edge; `thickness` is the line's height, whichever way it runs
 */
export function inkMask(im: Picture, box: Box, thickness: number, to: Uint8Array): void {
  const rim = Math.max(2, Math.round(thickness * 0.06))
  const found = inkOf(im, grown(box, 2 * rim))
  if (!found) return
  const { mask, x, y } = found
  mask.data.forEach((v, i) => {
    if (v < 0.1) return
    const [cx, cy] = [x + (i % mask.width), y + Math.floor(i / mask.width)]
    for (let py = Math.max(0, cy - rim); py <= Math.min(im.height - 1, cy + rim); py++)
      to.fill(
        255,
        py * im.width + Math.max(0, cx - rim),
        py * im.width + Math.min(im.width, cx + rim + 1),
      )
  })
}

/** the ink's box to a part of a pixel, from how full its outermost rows and columns are */
export function inkBox(m: Mask): Box | null {
  const col = new Float32Array(m.width)
  const row = new Float32Array(m.height)
  m.data.forEach((v, i) => {
    const x = i % m.width
    const y = Math.floor(i / m.width)
    col[x] = Math.max(col[x]!, v)
    row[y] = Math.max(row[y]!, v)
  })
  const ends = (a: Float32Array): [number, number] | null => {
    const first = a.findIndex((v) => v >= 0.3)
    if (first < 0) return null
    let last = a.length - 1
    while (a[last]! < 0.3) last--
    const faint = (v = 0) => (v > 0.12 ? v : 0)
    return [first + 1 - a[first]! - faint(a[first - 1]), last + a[last]! + faint(a[last + 1])]
  }
  const c = ends(col)
  const r = ends(row)
  return c && r && [c[0], r[0], c[1], r[1]]
}

/** how sharply the rows of a mask turned back by `deg` change: most when the text is level */
function sharpness(m: Mask, deg: number): number {
  const slope = Math.tan((deg * Math.PI) / 180)
  const reach = Math.ceil((Math.abs(slope) * m.width) / 2) + 2
  const rows = new Float32Array(m.height + 2 * reach)
  m.data.forEach((v, i) => {
    if (v < 0.1) return
    const at = Math.floor(i / m.width) - slope * ((i % m.width) - m.width / 2) + reach
    const y = Math.floor(at)
    rows[y]! += v * (1 - at + y)
    rows[y + 1]! += v * (at - y)
  })
  let sum = 0
  for (let i = 1; i < rows.length; i++) sum += (rows[i]! - rows[i - 1]!) ** 2
  return sum
}

function turnOf(im: Picture, line: Box): number {
  const ink = inkOf(im, line)
  if (!ink || line[2] - line[0] < 2 * (line[3] - line[1])) return 0
  let best = 0
  for (const [span, step] of [
    [MOST_TURN, 0.5],
    [0.4, 0.1],
  ] as const) {
    const from = best
    let top = -1
    for (let i = -Math.round(span / step); i <= Math.round(span / step); i++) {
      const s = sharpness(ink.mask, from + i * step)
      if (s > top) [top, best] = [s, from + i * step]
    }
  }
  return Math.abs(best) < 0.25 ? 0 : best
}

/** `box` of the picture, each `k` × `k` pixels made one */
function cut(im: Picture, box: Box, k: number): Picture {
  const [x0, y0] = [Math.floor(box[0]), Math.floor(box[1])]
  const width = Math.ceil((box[2] - x0) / k)
  const height = Math.ceil((box[3] - y0) / k)
  const data = new Uint8ClampedArray(width * height * 4)
  const near = (v: number, size: number) => Math.min(size - 1, Math.max(0, v))
  for (let i = 0; i < width * height; i++) {
    const sum = [0, 0, 0, 0]
    for (let j = 0; j < k * k; j++) {
      const x = near(x0 + (i % width) * k + (j % k), im.width)
      const y = near(y0 + Math.floor(i / width) * k + Math.floor(j / k), im.height)
      for (let c = 0; c < 4; c++) sum[c]! += im.data[(y * im.width + x) * 4 + c]!
    }
    for (let c = 0; c < 4; c++) data[i * 4 + c] = sum[c]! / (k * k)
  }
  return { data, width, height }
}

/** the picture turned back by `deg` about its middle */
function turned(im: Picture, deg: number, back: Line['back']): Picture {
  const data = new Uint8ClampedArray(im.data.length)
  const at = (x: number, y: number, c: number) =>
    im.data[
      (Math.min(im.height - 1, Math.max(0, y)) * im.width +
        Math.min(im.width - 1, Math.max(0, x))) *
        4 +
        c
    ]!
  for (let i = 0; i < im.width * im.height; i++) {
    const [px, py] = back((i % im.width) + 0.5, Math.floor(i / im.width) + 0.5)
    const [x, y] = [Math.floor(px - 0.5), Math.floor(py - 0.5)]
    const [u, v] = [px - 0.5 - x, py - 0.5 - y]
    for (let c = 0; c < 4; c++)
      data[i * 4 + c] =
        (1 - v) * ((1 - u) * at(x, y, c) + u * at(x + 1, y, c)) +
        v * ((1 - u) * at(x, y + 1, c) + u * at(x + 1, y + 1, c))
  }
  return { ...im, data }
}

/** the line of these words cut out of the picture, reduced and set level */
export function lineOf(im: Picture, words: readonly Box[]): Line {
  const tall = median(words.map((b) => b[3] - b[1]))
  const k = Math.max(1, Math.floor(tall / TALL))
  const around = grown(hull(words), Math.max(4, tall * 0.35))
  const small = cut(im, around, k)
  const [x0, y0] = [Math.floor(around[0]), Math.floor(around[1])]
  const boxes = words.map((b): Box => [
    (b[0] - x0) / k,
    (b[1] - y0) / k,
    (b[2] - x0) / k,
    (b[3] - y0) / k,
  ])
  const angle = turnOf(small, grown(hull(boxes), 2))
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
  const [cx, cy] = [small.width / 2, small.height / 2]
  const unlevel = (x: number, y: number): [number, number] => [
    cx + cos * (x - cx) - sin * (y - cy),
    cy + sin * (x - cx) + cos * (y - cy),
  ]
  return {
    image: angle ? turned(small, angle, unlevel) : small,
    angle,
    scale: k,
    back(x, y) {
      const [px, py] = unlevel(x, y)
      return [x0 + px * k, y0 + py * k]
    },
    words: boxes.map((b) => {
      // the upright box round a turned word is larger than the word: solve for the word's own
      const s = Math.abs(sin)
      const [w, h] = [b[2] - b[0], b[3] - b[1]]
      const own = cos * cos - s * s
      const [hw, hh] = [(w * cos - h * s) / own / 2, Math.max(h / 4, (h * cos - w * s) / own / 2)]
      const [dx, dy] = [(b[0] + b[2]) / 2 - cx, (b[1] + b[3]) / 2 - cy]
      const [x, y] = [cx + cos * dx + sin * dy, cy - sin * dx + cos * dy]
      return [x - hw, y - hh, x + hw, y + hh]
    }),
  }
}
