// SPDX-License-Identifier: Apache-2.0
/**
 * AI Upscale & Enhance's tiles (docs/spec/image-editor.md, AI Upscale & Enhance): the model is native ×4.
 * The picture is cut into tiles, each run with a margin of real neighbours as wide as the
 * model's receptive field (34 3×3 convolutions), and only the tile's own part of the output
 * is kept, so the result equals the whole-picture result exactly. 2× and Keep size average
 * each 2×2 or 4×4 block of the ×4 output (an area filter), tile by tile. Pure: no DOM.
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
 * Writes the tile's own part of the model's ×4 output (3 × 4·inHeight × 4·inWidth) into
 * the result (RGBA, `scale` times the picture, alpha 255), averaging each block of
 * (4 / scale)² output pixels. Each value is clamped to 0..1 before averaging and the
 * average rounded to a byte, so the bytes depend on the model's output only.
 */
export function writeTile(
  output: ArrayLike<number>,
  t: Tile,
  scale: Scale,
  result: Uint8ClampedArray,
  resultWidth: number,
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
      result[to + 3] = 255
    }
}

/** runs the model on a tile's input (1 × 3 × height × width) and returns its ×4 output */
export type RunModel = (
  input: Float32Array,
  height: number,
  width: number,
) => Promise<ArrayLike<number>>

/** the whole upscale, tile after tile; `onTiles` hears each finished tile */
export async function upscaleTiles(
  run: RunModel,
  pixels: Pixels,
  scale: Scale,
  onTiles?: (done: number, total: number) => void,
  tile = TILE,
): Promise<Pixels> {
  const size = upscaleSize(pixels.width, pixels.height, scale)
  const data = new Uint8ClampedArray(size.width * size.height * 4)
  const tiles = tilePlan(pixels.width, pixels.height, tile)
  onTiles?.(0, tiles.length)
  for (const [i, t] of tiles.entries()) {
    const output = await run(tileInput(pixels, t), t.inHeight, t.inWidth)
    writeTile(output, t, scale, data, size.width)
    onTiles?.(i + 1, tiles.length)
  }
  return { ...size, data }
}
