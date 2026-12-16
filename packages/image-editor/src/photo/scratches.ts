// SPDX-License-Identifier: Apache-2.0
// Remove Scratches & Dust's detector and fill (docs/spec/image-editor.md, Blur Background and
// Remove Scratches & Dust): small bright or dark marks found by the top-hats of the luma, kept
// when their shape is a speck's or a scratch's, then filled by the Content-aware fill.
import { luma } from '../adjust/maths'
import { noiseSigma } from '../adjust/auto'
import type { inpaint as Inpaint } from '../patchmatch'
import type { Pixels } from '../pixels'

// Set only where the fill may run (the filter worker, the command line, tests): the patch
// fill never ships in a page chunk (tools/check-web-build/pictures.mjs).
let inpaint: typeof Inpaint = () => {
  throw new Error('Remove Scratches & Dust runs in the filter worker')
}

/** gives the fill its patch search: the Content-aware fill's `inpaint` */
export const usePatchFill = (fill: typeof Inpaint): void => void (inpaint = fill)

export type Defects = 'dust' | 'scratches' | 'dustAndScratches'

interface DefectOptions {
  defects: Defects
  /** 0–100: higher finds fainter marks */
  sensitivity: number
  /** px: the widest scratch, the largest speck */
  maxSize: number
}

/** reused line buffers of the running minimum and maximum */
interface Lines {
  pad: Float32Array
  g: Float32Array
  h: Float32Array
}

/**
 * The maximum over a window of `k` along `count` lines of `len` values, the window centred
 * (k odd) and cut at the ends: van Herk and Gil-Werman, three comparisons a value whatever
 * `k`. Line `j`'s value `i` is at `j * lineStep + i * step`.
 */
function runLines(
  src: Float32Array,
  dst: Float32Array,
  count: number,
  len: number,
  lineStep: number,
  step: number,
  k: number,
  { pad, g, h }: Lines,
): void {
  const r = (k - 1) >> 1
  const size = Math.ceil((len + 2 * r) / k) * k
  for (let j = 0; j < count; j++) {
    const base = j * lineStep
    pad.fill(-Infinity, 0, size)
    for (let i = 0; i < len; i++) pad[r + i] = src[base + i * step]!
    for (let i = 0; i < size; i++) {
      const v = pad[i]!
      g[i] = i % k && g[i - 1]! > v ? g[i - 1]! : v
    }
    for (let i = size - 1; i >= 0; i--) {
      const v = pad[i]!
      h[i] = i % k !== k - 1 && h[i + 1]! > v ? h[i + 1]! : v
    }
    for (let i = 0; i < len; i++) {
      const a = h[i]!
      const b = g[i + k - 1]!
      dst[base + i * step] = a > b ? a : b
    }
  }
}

/** `plane` dilated (max) or eroded (the maximum of its negative) by a k × k square, in place */
function square(plane: Float32Array, w: number, h: number, k: number, max: boolean): Float32Array {
  const n = Math.ceil((Math.max(w, h) + k) / k + 1) * k
  const lines = { pad: new Float32Array(n), g: new Float32Array(n), h: new Float32Array(n) }
  if (!max) for (let q = 0; q < w * h; q++) plane[q] = -plane[q]!
  const rows = new Float32Array(w * h)
  runLines(plane, rows, h, w, w, 1, k, lines)
  runLines(rows, plane, w, h, 1, w, k, lines)
  if (!max) for (let q = 0; q < w * h; q++) plane[q] = -plane[q]!
  return plane
}

/** a 0/1 mask grown by `r` px (a square) */
function grow(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const plane = new Float32Array(mask.length)
  for (let q = 0; q < mask.length; q++) plane[q] = mask[q]!
  square(plane, w, h, 2 * r + 1, true)
  const out = new Uint8Array(mask.length)
  for (let q = 0; q < mask.length; q++) out[q] = plane[q]! > 0 ? 1 : 0
  return out
}

/**
 * The pixels of `src` that are dust or scratches (1) by the options: the luma's white and
 * black top-hats with a square of side maxSize + 2, seeds above a threshold that falls with
 * the sensitivity and rises with the noise, grown to their neighbours above half of it, each
 * 8-connected part kept by its shape unless it is a speck in a crowd of specks (a scratch
 * keeps only its pixels clear of other marks), the kept parts grown by 1 px.
 */
export function findDefects(src: Pixels, options: DefectOptions): Uint8Array {
  const { width: w, height: h, data } = src
  const n = w * h
  const size = Math.max(1, Math.round(options.maxSize))
  const k = size + 2 + ((size + 2) % 2 ? 0 : 1)
  const y = new Float32Array(n)
  for (let q = 0; q < n; q++) y[q] = luma(data[q * 4]!, data[q * 4 + 1]!, data[q * 4 + 2]!)
  const opened = square(square(y.slice(), w, h, k, false), w, h, k, true)
  const closed = square(square(y.slice(), w, h, k, true), w, h, k, false)
  const high = 6 + 0.5 * (100 - options.sensitivity) + 3 * noiseSigma(src)
  const speckSide = 1.5 * size + 1
  const scratchLong = Math.max(12, 4 * size)
  // a scratch's mean width (its pixels over its length) stays thin however it curves or crosses another
  const isScratch = (count: number, across: number) =>
    across >= scratchLong && count / across <= size
  const shaped = (count: number, across: number) => across <= speckSide || isScratch(count, across)
  // specks that crowd are the picture's own texture (a star field, sparkle on water); dust is
  // sparse. The radius follows the picture's size too: a large night photo's stars lie far
  // apart in pixels but are still many to the frame
  const crowd = Math.max(5 * size, Math.min(w, h) / 6)
  const cols = Math.ceil(w / crowd) + 2
  const cell = (x: number, y: number) =>
    (Math.floor(y / crowd) + 1) * cols + Math.floor(x / crowd) + 1
  // the share of a speck's circle inside the photo, on a 16 × 16 grid: by an edge part of the
  // circle is outside, so a star there has fewer neighbours, and needs as many fewer
  const inFrame = (x: number, y: number) => {
    if (x >= crowd && y >= crowd && x <= w - crowd && y <= h - crowd) return 1
    let inside = 0
    let all = 0
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 16; j++) {
        const [dx, dy] = [((i + 0.5) / 8 - 1) * crowd, ((j + 0.5) / 8 - 1) * crowd]
        if (dx * dx + dy * dy > crowd * crowd) continue
        all++
        if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) inside++
      }
    return inside / all
  }
  const mask = new Uint8Array(n)
  const mark = (parts: Part[], clear: (p: Part) => number[]) => {
    const cells = new Map<number, Part[]>()
    for (const p of parts) {
      if (p.across > speckSide) continue
      const key = cell(p.x, p.y)
      const list = cells.get(key)
      if (list) list.push(p)
      else cells.set(key, [p])
    }
    const sparse = (s: Part) => {
      // at least 2 even in a corner: one other speck near it is still sparse dust
      const need = Math.max(2, Math.ceil(6 * inFrame(s.x, s.y)))
      let near = 0
      for (let dy = -crowd; dy <= crowd; dy += crowd)
        for (let dx = -crowd; dx <= crowd; dx += crowd)
          for (const o of cells.get(cell(s.x + dx, s.y + dy)) ?? [])
            if (o !== s && Math.hypot(o.x - s.x, o.y - s.y) <= crowd && ++near >= need) return false
      return true
    }
    for (const p of parts) {
      const scratch = isScratch(p.part.length, p.across)
      const speck = p.across <= speckSide && options.defects !== 'scratches' && sparse(p)
      if (speck) for (const q of p.part) mask[q] = 1
      else if (scratch && options.defects !== 'dust') for (const q of clear(p)) mask[q] = 1
    }
  }
  // light and dark marks apart: the strip of background between a dark scratch and a dark
  // edge close to it is a light mark, and must not join the scratch into one wide part
  const light = opened
  const dark = closed
  for (let q = 0; q < n; q++) {
    light[q] = y[q]! - opened[q]!
    dark[q] = closed[q]! - y[q]!
  }
  // a mark also differs from the median round it: where two scratches cut a sliver off an
  // object, the sliver is thin but has the object's colour, so it stays
  const hist = new Uint32Array(256)
  for (let q = 0; q < n; q++) {
    if (light[q]! < high / 2 && dark[q]! < high / 2) continue
    const m = medianAround(y, w, h, q, size, hist)
    light[q] = Math.min(light[q]!, y[q]! - m)
    dark[q] = Math.min(dark[q]!, m - y[q]!)
  }
  // a line in a crowd of lines is the picture's own (grass, twigs, wood grain, the edges of a
  // stack of paper), never a print's scratch: only a scratch's pixels in clear ground go. The
  // crowd is every mark larger than a speck, of either kind (stars are the specks' own rule)
  const kinds = [seededParts(light, w, h, high), seededParts(dark, w, h, high)]
  const lines = kinds.flat().filter((p) => p.across > speckSide)
  const clear = clearOf(lines, w, h, LINE_REACH * size)
  for (const parts of kinds)
    mark(
      parts.filter((p) => shaped(p.part.length, p.across)),
      clear,
    )
  return grow(mask, w, h, 1)
}

/** the square a scratch pixel's crowd is counted in: radius 5 × Max size */
const LINE_REACH = 5
/** the most of that square other marks may cover round a scratch pixel that goes */
const LINE_CROWD = 0.06

/**
 * A part's pixels in clear ground: those where the pixels of `lines` cover at most LINE_CROWD
 * of the square of radius `r` round them, beyond the part's own share of it (its mean width
 * across the square).
 */
function clearOf(lines: Part[], w: number, h: number, r: number): (p: Part) => number[] {
  r = Math.max(1, Math.round(r))
  const W = w + 1
  const on = new Uint8Array(w * h)
  for (const { part } of lines) for (const q of part) on[q] = 1
  const sums = new Uint32Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += on[y * w + x]!
      sums[(y + 1) * W + x + 1] = sums[y * W + x + 1]! + row
    }
  }
  return ({ part, across }) => {
    const width = part.length / across
    return part.filter((q) => {
      const px = q % w
      const py = (q - px) / w
      const [x0, x1] = [Math.max(0, px - r), Math.min(w, px + r + 1)]
      const [y0, y1] = [Math.max(0, py - r), Math.min(h, py + r + 1)]
      const marked =
        sums[y1 * W + x1]! - sums[y0 * W + x1]! - sums[y1 * W + x0]! + sums[y0 * W + x0]!
      // the part's own pixels in the square: its width along the square's longer side, which
      // the frame cuts short by an edge
      const own = width * Math.max(x1 - x0, y1 - y0)
      return marked - own <= LINE_CROWD * (x1 - x0) * (y1 - y0)
    })
  }
}

/** the median of `y` in the square of radius `r` round pixel `q`, cut at the edges */
function medianAround(
  y: Float32Array,
  w: number,
  h: number,
  q: number,
  r: number,
  hist: Uint32Array,
): number {
  const px = q % w
  const py = (q - px) / w
  const [x0, x1] = [Math.max(0, px - r), Math.min(w - 1, px + r)]
  const [y0, y1] = [Math.max(0, py - r), Math.min(h - 1, py + r)]
  hist.fill(0)
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) hist[Math.round(y[j * w + i]!)]!++
  const half = ((x1 - x0 + 1) * (y1 - y0 + 1)) / 2
  let seen = 0
  let v = 0
  while ((seen += hist[v]!) < half) v++
  return v
}

/** an 8-connected part: its pixels, the diagonal of its box and the box's centre */
interface Part {
  part: number[]
  across: number
  x: number
  y: number
}

/**
 * Each 8-connected part of the pixels whose `response` is at least half of `high` that holds
 * a seed of at least `high`.
 */
function seededParts(response: Float32Array, w: number, h: number, high: number): Part[] {
  const low = high / 2
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  const parts: Part[] = []
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || response[start]! < low) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    const part: number[] = []
    let seed = false
    let [x0, y0, x1, y1] = [w, h, 0, 0]
    while (top) {
      const q = stack[--top]!
      part.push(q)
      if (response[q]! >= high) seed = true
      const px = q % w
      const py = (q - px) / w
      x0 = Math.min(x0, px)
      y0 = Math.min(y0, py)
      x1 = Math.max(x1, px + 1)
      y1 = Math.max(y1, py + 1)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx
          const ny = py + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const m = ny * w + nx
          if (seen[m] || response[m]! < low) continue
          seen[m] = 1
          stack[top++] = m
        }
    }
    const across = Math.hypot(x1 - x0, y1 - y0)
    if (seed) parts.push({ part, across, x: (x0 + x1) / 2, y: (y0 + y1) / 2 })
  }
  return parts
}

/** how far apart two marks may be and still share one fill (and that fill's margin) */
const margin = (maxSize: number) => 2 * Math.max(1, Math.round(maxSize)) + 16

/**
 * Fills the pixels of `mask` in `p` (in place) by the Content-aware fill, each group of marks
 * closer than the margin in a box of its own grown by it; `progress` hears the share done.
 * @public the worker hands this module to filters/remove-scratches.ts (`useDetector`)
 */
export function fillDefects(
  p: Pixels,
  mask: Uint8Array,
  maxSize: number,
  progress?: (share: number) => void,
): void {
  const { width: w, height: h } = p
  const m = margin(maxSize)
  const near = grow(mask, w, h, m)
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  const boxes: [number, number, number, number, number][] = []
  let total = 0
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !near[start]) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    let [x0, y0, x1, y1, holes] = [w, h, 0, 0, 0]
    while (top) {
      const q = stack[--top]!
      const x = q % w
      const y = (q - x) / w
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x + 1)
      y1 = Math.max(y1, y + 1)
      holes += mask[q]!
      for (const nq of [q - 1, q + 1, q - w, q + w]) {
        if (nq < 0 || nq >= w * h || seen[nq] || !near[nq]) continue
        if ((nq === q - 1 && x === 0) || (nq === q + 1 && x === w - 1)) continue
        seen[nq] = 1
        stack[top++] = nq
      }
    }
    boxes.push([x0, y0, x1, y1, holes])
    total += holes
  }
  let done = 0
  for (const [x0, y0, x1, y1, holes] of boxes) {
    const bw = x1 - x0
    const bh = y1 - y0
    const data = new Uint8ClampedArray(bw * bh * 4)
    const hole = new Uint8Array(bw * bh)
    for (let y = 0; y < bh; y++) {
      data.set(p.data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1) * 4), y * bw * 4)
      hole.set(mask.subarray((y + y0) * w + x0, (y + y0) * w + x1), y * bw)
    }
    inpaint({ width: bw, height: bh, data }, hole)
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++)
        if (hole[y * bw + x])
          p.data.set(
            data.subarray((y * bw + x) * 4, (y * bw + x) * 4 + 4),
            ((y + y0) * w + x + x0) * 4,
          )
    progress?.((done += holes) / (total || 1))
  }
}
