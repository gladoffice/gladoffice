// SPDX-License-Identifier: Apache-2.0
/**
 * The tiles of every tiled model (docs/spec/image-editor.md, Smart Upscale & Enhance and Smart
 * Denoise). The picture is cut into tiles, each run with a margin of real neighbours, and only
 * the tile's own part of the output is kept. The upscaler is native ×4 and its margin is its
 * receptive field (34 3×3 convolutions), so its tiled result equals the whole-picture result
 * exactly; 2× and Keep size average each 2×2 or 4×4 block of the ×4 output (an area filter),
 * tile by tile. The denoiser is ×1 and needs sides that are multiples of 16, so each tile's
 * input is padded by repeating its edge pixels. The model sees colours only: fully transparent
 * pixels first take the colour of their nearest visible pixel (`bleedColours`), so hidden
 * colours leave no fringe, and the result carries the picture's own alpha, sampled at the new
 * size. Pure: no DOM.
 */
import type { Pixels } from './colour'
import { DENOISE_MODEL_FILE, LARGER_UPSCALE_FILE, UPSCALE_MODEL_FILE } from './folder'

/** a tiled model: its file, its output's factor, the margin its tiles run with, and the multiple its input sides must be */
interface TileModel {
  file: string
  native: 1 | 4
  margin: number
  multiple: number
}

export const TILE_MODELS = {
  upscale: { file: UPSCALE_MODEL_FILE, native: 4, margin: 34, multiple: 1 },
  // its receptive field is hundreds of pixels, so tiled is close to whole, never equal; the
  // upscaler's margin keeps the dialog's crop and estimate the same for both
  upscaleLarger: { file: LARGER_UPSCALE_FILE, native: 4, margin: 34, multiple: 1 },
  // the margin is not the receptive field: the network's channel attention averages the
  // whole tile, so tiled is close to whole, never equal (measured in the spec)
  denoise: { file: DENOISE_MODEL_FILE, native: 1, margin: 32, multiple: 16 },
} as const satisfies Record<string, TileModel>

export type TileModelName = keyof typeof TILE_MODELS

/** the upscaler's own factor */
export const NATIVE = TILE_MODELS.upscale.native
/** a tile's side, without its margin */
const TILE = 256
/** the upscaler's margin: its whole receptive field */
export const MARGIN: number = TILE_MODELS.upscale.margin

export type Scale = 1 | 2 | 4

const padded = (side: number, multiple: number) => Math.ceil(side / multiple) * multiple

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

/** whether the result stays within `maxSide` px a side and `maxArea` px in all */
export function fitsLimits(
  width: number,
  height: number,
  scale: Scale,
  maxSide: number,
  maxArea = Infinity,
) {
  return Math.max(width, height) * scale <= maxSide && width * height * scale * scale <= maxArea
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

/** the input pixels the model runs for a picture: each tile with its margin and padding (the estimate) */
export function workPixels(width: number, height: number, name: TileModelName = 'upscale'): number {
  const { margin, multiple } = TILE_MODELS[name]
  return tilePlan(width, height, TILE, margin).reduce(
    (sum, t) => sum + padded(t.inWidth, multiple) * padded(t.inHeight, multiple),
    0,
  )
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

/**
 * the model's input for a tile as bytes: planar RGB (1 × 3 × h × w), its sides padded to
 * `multiple` by repeating the input's last row and column
 */
function tileBytes({ width, data }: Pixels, t: Tile, w: number, h: number): Uint8Array {
  const plane = w * h
  const input = new Uint8Array(plane * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sy = t.inY + Math.min(y, t.inHeight - 1)
      const sx = t.inX + Math.min(x, t.inWidth - 1)
      const from = (sy * width + sx) * 4
      const to = y * w + x
      input[to] = data[from]!
      input[plane + to] = data[from + 1]!
      input[2 * plane + to] = data[from + 2]!
    }
  return input
}

/** bytes as the model reads them, 0..1; the native runtime does the same (native-compute.md, Commands) */
export function unorm8ToFloat(bytes: Uint8Array): Float32Array {
  const out = new Float32Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i]! / 255
  return out
}

/**
 * A model's output (`channels` planes of `height × width`) as bytes, each block × block block
 * averaged: each value clamped to 0..1 before averaging and the average rounded to a byte, so
 * the colours depend on the model's output only. The native runtime's `unorm8` answer is the
 * same arithmetic in Rust, bit for bit (native-compute.md, Commands).
 */
export function toUnorm8(
  output: ArrayLike<number>,
  channels: number,
  height: number,
  width: number,
  block: number,
): Uint8Array {
  const w = width / block
  const h = height / block
  const area = block * block
  const bytes = new Uint8Array(channels * h * w)
  for (let c = 0; c < channels; c++)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let sum = 0
        for (let by = 0; by < block; by++) {
          const row = (c * height + y * block + by) * width + x * block
          for (let bx = 0; bx < block; bx++) sum += Math.min(1, Math.max(0, output[row + bx]!))
        }
        bytes[(c * h + y) * w + x] = Math.round((sum / area) * 255)
      }
  return bytes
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
 * Writes the tile's own part of the model's output, as `toUnorm8` bytes at the result's scale
 * (3 × scale·h × scale·w, the padded input's sides), into the result (RGBA, `scale` times the
 * picture); the alpha is the picture's (`source`, sampled at the result's size: the worker
 * always passes it), or opaque when none is given.
 */
export function writeTile(
  bytes: Uint8Array,
  t: Tile,
  scale: Scale,
  result: Uint8ClampedArray,
  resultWidth: number,
  source?: Pixels,
  { multiple }: TileModel = TILE_MODELS.upscale,
): void {
  const outWidth = padded(t.inWidth, multiple) * scale
  const plane = outWidth * padded(t.inHeight, multiple) * scale
  const left = (t.x - t.inX) * scale
  const top = (t.y - t.inY) * scale
  for (let y = 0; y < t.height * scale; y++)
    for (let x = 0; x < t.width * scale; x++) {
      const to = ((t.y * scale + y) * resultWidth + t.x * scale + x) * 4
      for (let c = 0; c < 3; c++)
        result[to + c] = bytes[c * plane + (top + y) * outWidth + left + x]!
      result[to + 3] = source ? alphaAt(source, scale, t.x * scale + x, t.y * scale + y) : 255
    }
}

/** runs the model on a tile's input (1 × 3 × height × width) and returns its output */
export type RunModel = (
  input: Float32Array,
  height: number,
  width: number,
) => Promise<ArrayLike<number>>

/**
 * runs the model on a tile's input bytes and answers its output as `toUnorm8(…, block)` bytes,
 * or null when the runtime takes float32 only (the native runtime's 8-bit runs, native-compute.md)
 */
export type RunBytes = (
  input: Uint8Array,
  height: number,
  width: number,
  block: number,
) => Promise<Uint8Array | null>

interface TileOptions {
  /** the tiled model (the upscaler by default) */
  model?: TileModelName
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
  /** the runtime's 8-bit runs, tried before `run` on every tile */
  runBytes?: RunBytes
}

/**
 * The whole job, tile after tile, with the picture's own alpha (its hidden colours are
 * filled in place first: `pixels` is the caller's copy); `ms` is the time the model takes for
 * the whole picture, without a fresh session's warm-up, for the estimate of a larger job
 */
export async function upscaleTiles(
  run: RunModel,
  pixels: Pixels,
  scale: Scale,
  {
    model = 'upscale',
    onTiles,
    stop,
    tile = TILE,
    between,
    warm = true,
    runBytes,
  }: TileOptions = {},
): Promise<Pixels & { ms: number }> {
  const spec = TILE_MODELS[model]
  const block = spec.native / scale
  const once = async (input: Uint8Array, h: number, w: number) =>
    (await runBytes?.(input, h, w, block)) ??
    toUnorm8(await run(unorm8ToFloat(input), h, w), 3, h * spec.native, w * spec.native, block)
  bleedColours(pixels)
  const size = upscaleSize(pixels.width, pixels.height, scale)
  const data = new Uint8ClampedArray(size.width * size.height * 4)
  const tiles = tilePlan(pixels.width, pixels.height, tile, spec.margin)
  const sides = (t: Tile) =>
    [padded(t.inWidth, spec.multiple), padded(t.inHeight, spec.multiple)] as const
  const work = (t: Tile) => sides(t)[0] * sides(t)[1]
  /** the time measured, and the input pixels it covers */
  let ms = 0
  let timed = 0
  onTiles?.(0, tiles.length)
  for (const [i, t] of tiles.entries()) {
    await between?.()
    if (stop?.()) throw new DOMException('the job was cancelled', 'AbortError')
    const [w, h] = sides(t)
    const input = tileBytes(pixels, t, w, h)
    let started = performance.now()
    let output = await once(input, h, w)
    if (i === 0 && !warm && tiles.length === 1) {
      started = performance.now()
      output = await once(input, h, w)
    }
    if (i > 0 || warm || tiles.length === 1) {
      ms += performance.now() - started
      timed += work(t)
    }
    writeTile(output, t, scale, data, size.width, pixels, spec)
    onTiles?.(i + 1, tiles.length)
  }
  const all = tiles.reduce((sum, t) => sum + work(t), 0)
  return { ...size, data, ms: timed ? (ms * all) / timed : 0 }
}
