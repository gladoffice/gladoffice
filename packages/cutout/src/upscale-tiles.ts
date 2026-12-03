// SPDX-License-Identifier: Apache-2.0
/**
 * Smart Upscale & Enhance's tiles (docs/spec/image-editor.md, Smart Upscale & Enhance): the
 * model is native ×4. The picture is cut into tiles, each run with a margin of real
 * neighbours as wide as the model's receptive field (34 3×3 convolutions), and only the
 * tile's own part of the output is kept, so the result equals the whole-picture result
 * exactly. 2× and Keep size average each 2×2 or 4×4 block of the ×4 output (an area filter),
 * tile by tile. The model sees colours only: fully transparent pixels first take the colour
 * of their nearest visible pixel (`bleedColours`), so hidden colours leave no fringe, and the
 * result carries the picture's own alpha, sampled at the new size. Pure: no DOM.
 */
import type { Pixels } from './colour'

/** the model's own factor */
export const NATIVE = 4
/** a tile's side, without its margin */
const TILE = 256
/** the margin each tile is run with: the model's whole receptive field */
export const MARGIN = 34

export type Scale = 1 | 2 | 4

/** a tile: its own part (`x`, `y`, `width`, `height`) and what the model sees (`in…`), the
 * own part with the margin, clipped at the picture's edges */
export interface Tile {
  x: number
  y: number
  width: number
  height: number
  inX: number
  inY: number
  inWidth: number
  inHeight: number
}

/** the result's size */
export function upscaleSize(width: number, height: number, scale: Scale) {
  return { width: width * scale, height: height * scale }
}

/** whether the result stays within `maxSide` px a side */
export function fitsMaxSide(width: number, height: number, scale: Scale, maxSide: number) {
  return Math.max(width, height) * scale <= maxSide
}

/** the tiles, row by row; their own parts cover the picture exactly once */
export function tilePlan(width: number, height: number, tile = TILE, margin = MARGIN): Tile[] {
  const tiles: Tile[] = []
  for (let y = 0; y < height; y += tile)
    for (let x = 0; x < width; x += tile) {
      const w = Math.min(tile, width - x)
      const h = Math.min(tile, height - y)
      const inX = Math.max(0, x - margin)
      const inY = Math.max(0, y - margin)
      tiles.push({
        x,
        y,
        width: w,
        height: h,
        inX,
        inY,
        inWidth: Math.min(width, x + w + margin) - inX,
        inHeight: Math.min(height, y + h + margin) - inY,
      })
    }
  return tiles
}

/** the input pixels the model runs for a picture: each tile with its margin (the estimate) */
export function workPixels(width: number, height: number): number {
  return tilePlan(width, height).reduce((sum, t) => sum + t.inWidth * t.inHeight, 0)
}

/** a duration in the UI language: whole minutes, or seconds (by tens) under a minute */
export function formatDuration(ms: number, code: string): string {
  const seconds = Math.max(10, Math.round(ms / 10_000) * 10)
  const [value, unit] = seconds < 60 ? [seconds, 'second'] : [Math.round(seconds / 60), 'minute']
  return new Intl.NumberFormat(code, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
}

/**
 * Gives every fully transparent pixel the colour of its nearest pixel that is not (a
 * breadth-first fill, in place; alpha unchanged): the model reads colours only, and a
 * hidden colour beside an edge would otherwise bleed into the visible pixels. A picture
 * with no visible pixel is left as it is.
 */
function bleedColours({ width, height, data }: Pixels): void {
  const count = width * height
  // an opaque photo has nothing to fill: no queue of the picture's size
  let hidden = false
  for (let i = 3; i < data.length && !hidden; i += 4) hidden = !data[i]
  if (!hidden) return
  const queue = new Int32Array(count)
  const seen = new Uint8Array(count)
  let head = 0
  let tail = 0
  for (let q = 0; q < count; q++)
    if (data[q * 4 + 3]) {
      seen[q] = 1
      queue[tail++] = q
    }
  if (!tail || tail === count) return
  while (head < tail) {
    const q = queue[head++]!
    const x = q % width
    for (const n of [x > 0 ? q - 1 : -1, x < width - 1 ? q + 1 : -1, q - width, q + width]) {
      if (n < 0 || n >= count || seen[n]) continue
      seen[n] = 1
      data.copyWithin(n * 4, q * 4, q * 4 + 3)
      queue[tail++] = n
    }
  }
}

/** the model's input for a tile: planar RGB, 0..1 (1 × 3 × inHeight × inWidth) */
function tileInput({ width, data }: Pixels, t: Tile): Float32Array {
  const plane = t.inWidth * t.inHeight
  const input = new Float32Array(plane * 3)
  for (let y = 0; y < t.inHeight; y++)
    for (let x = 0; x < t.inWidth; x++) {
      const from = ((t.inY + y) * width + t.inX + x) * 4
      const to = y * t.inWidth + x
      input[to] = data[from]! / 255
      input[plane + to] = data[from + 1]! / 255
      input[2 * plane + to] = data[from + 2]! / 255
    }
  return input
}

/**
 * the picture's alpha at result pixel (x, y) of a `scale` times larger result: bilinear (the
 * dialog's preview shows the same)
 */
export function alphaAt(
  { width, height, data }: Pixels,
  scale: Scale,
  x: number,
  y: number,
): number {
  if (scale === 1) return data[(y * width + x) * 4 + 3]!
  const sx = Math.min(width - 1, Math.max(0, (x + 0.5) / scale - 0.5))
  const sy = Math.min(height - 1, Math.max(0, (y + 0.5) / scale - 0.5))
  const x0 = Math.floor(sx)
  const y0 = Math.floor(sy)
  const x1 = Math.min(width - 1, x0 + 1)
  const y1 = Math.min(height - 1, y0 + 1)
  const fx = sx - x0
  const fy = sy - y0
  const a = (px: number, py: number) => data[(py * width + px) * 4 + 3]!
  const top = a(x0, y0) * (1 - fx) + a(x1, y0) * fx
  const bottom = a(x0, y1) * (1 - fx) + a(x1, y1) * fx
  return Math.round(top * (1 - fy) + bottom * fy)
}

/**
 * Writes the tile's own part of the model's ×4 output (3 × 4·inHeight × 4·inWidth) into
 * the result (RGBA, `scale` times the picture), averaging each block of (4 / scale)² output
 * pixels. Each value is clamped to 0..1 before averaging and the average rounded to a byte,
 * so the colours depend on the model's output only; the alpha is the picture's (`source`,
 * sampled at the result's size: the worker always passes it), or opaque when none is given.
 */
export function writeTile(
  output: ArrayLike<number>,
  t: Tile,
  scale: Scale,
  result: Uint8ClampedArray,
  resultWidth: number,
  source?: Pixels,
): void {
  const block = NATIVE / scale
  const outWidth = t.inWidth * NATIVE
  const plane = outWidth * t.inHeight * NATIVE
  const left = (t.x - t.inX) * NATIVE
  const top = (t.y - t.inY) * NATIVE
  const area = block * block
  for (let y = 0; y < t.height * scale; y++)
    for (let x = 0; x < t.width * scale; x++) {
      const to = ((t.y * scale + y) * resultWidth + t.x * scale + x) * 4
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let by = 0; by < block; by++) {
          const row = c * plane + (top + y * block + by) * outWidth + left + x * block
          for (let bx = 0; bx < block; bx++) sum += Math.min(1, Math.max(0, output[row + bx]!))
        }
        result[to + c] = Math.round((sum / area) * 255)
      }
      result[to + 3] = source ? alphaAt(source, scale, t.x * scale + x, t.y * scale + y) : 255
    }
}

/** runs the model on a tile's input (1 × 3 × height × width) and returns its ×4 output */
export type RunModel = (
  input: Float32Array,
  height: number,
  width: number,
) => Promise<ArrayLike<number>>

interface TileOptions {
  /** hears each finished tile */
  onTiles?(done: number, total: number): void
  /** asked before each tile: true stops the job (an AbortError) */
  stop?(): boolean
  /** a tile's side (tests) */
  tile?: number
  /** runs before each tile: the worker's short requests that came meanwhile (src/protocol.ts) */
  between?(): Promise<void>
  /**
   * the model ran before: its first run (a GPU's shader compile, the session's warm-up) is
   * behind it. Else the first tile is left out of `ms` (one tile alone runs once more for it)
   */
  warm?: boolean
}

/**
 * The whole upscale, tile after tile, with the picture's own alpha (its hidden colours are
 * filled in place first: `pixels` is the caller's copy); `ms` is the time the model takes for
 * the whole picture, without a fresh session's warm-up, for the estimate of a larger job
 */
export async function upscaleTiles(
  run: RunModel,
  pixels: Pixels,
  scale: Scale,
  { onTiles, stop, tile = TILE, between, warm = true }: TileOptions = {},
): Promise<Pixels & { ms: number }> {
  bleedColours(pixels)
  const size = upscaleSize(pixels.width, pixels.height, scale)
  const data = new Uint8ClampedArray(size.width * size.height * 4)
  const tiles = tilePlan(pixels.width, pixels.height, tile)
  const work = (t: Tile) => t.inWidth * t.inHeight
  /** the time measured, and the input pixels it covers */
  let ms = 0
  let timed = 0
  onTiles?.(0, tiles.length)
  for (const [i, t] of tiles.entries()) {
    await between?.()
    if (stop?.()) throw new DOMException('the upscale was cancelled', 'AbortError')
    const input = tileInput(pixels, t)
    let started = performance.now()
    let output = await run(input, t.inHeight, t.inWidth)
    if (i === 0 && !warm && tiles.length === 1) {
      started = performance.now()
      output = await run(input, t.inHeight, t.inWidth)
    }
    if (i > 0 || warm || tiles.length === 1) {
      ms += performance.now() - started
      timed += work(t)
    }
    writeTile(output, t, scale, data, size.width, pixels)
    onTiles?.(i + 1, tiles.length)
  }
  const all = tiles.reduce((sum, t) => sum + work(t), 0)
  return { ...size, data, ms: timed ? (ms * all) / timed : 0 }
}
