// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeBzz } from '../src/bzz'
import { readNetpbm } from './pictures'

export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)))
}

/** A reference bitmap rendered by DjVuLibre's ddjvu (PBM, PGM or PPM, maybe BZZ-packed). */
export function reference(name: string): { width: number; height: number; rgba: Uint8Array } {
  const bytes = fixture(name)
  return readNetpbm(name.endsWith('.bzz') ? decodeBzz(bytes) : bytes)
}

/** Per-channel differences between two RGBA pictures of the same size. */
export function compare(
  a: { width: number; height: number; rgba: Uint8Array },
  b: { width: number; height: number; rgba: Uint8Array },
): { max: number; mean: number; within1: number } {
  if (a.width !== b.width || a.height !== b.height)
    throw new Error(`size ${a.width}x${a.height} vs ${b.width}x${b.height}`)
  let max = 0
  let sum = 0
  let close = 0
  const n = a.width * a.height
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(a.rgba[i * 4 + k]! - b.rgba[i * 4 + k]!)
      if (d > max) max = d
      sum += d
      if (d <= 1) close++
    }
  return { max, mean: sum / (n * 3), within1: close / (n * 3) }
}

/** Drops `top` rows and `left` columns (a partial edge DjVuLibre leaves out at a reduction). */
export function crop(
  img: { width: number; height: number; rgba: Uint8Array },
  left: number,
  top: number,
): { width: number; height: number; rgba: Uint8Array } {
  const width = img.width - left
  const height = img.height - top
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    rgba.set(
      img.rgba.subarray(
        ((y + top) * img.width + left) * 4,
        ((y + top) * img.width + img.width) * 4,
      ),
      y * width * 4,
    )
  return { width, height, rgba }
}
