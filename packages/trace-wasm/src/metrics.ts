// SPDX-License-Identifier: Apache-2.0
// Measures trace fidelity and downsamples pictures by averaging pixel areas.
import type { Rgb, Rgba, TraceResult } from './types'

export function composite(rgba: Rgba, background: Rgb = [255, 255, 255]): Rgba {
  const data = new Uint8ClampedArray(rgba.data.length)
  for (let p = 0; p < data.length; p += 4) {
    const alpha = rgba.data[p + 3]! / 255
    data[p] = background[0] + (rgba.data[p]! - background[0]) * alpha
    data[p + 1] = background[1] + (rgba.data[p + 1]! - background[1]) * alpha
    data[p + 2] = background[2] + (rgba.data[p + 2]! - background[2]) * alpha
    data[p + 3] = 255
  }
  return { width: rgba.width, height: rgba.height, data }
}

function checkDimensions(a: Rgba, b: Rgba): void {
  if (a.width !== b.width || a.height !== b.height) {
    throw new RangeError('Compare pictures of the same size.')
  }
}

export function mae(a: Rgba, b: Rgba): number {
  checkDimensions(a, b)
  const left = composite(a).data
  const right = composite(b).data
  let total = 0
  for (let p = 0; p < left.length; p += 4) {
    total += Math.abs(left[p]! - right[p]!)
    total += Math.abs(left[p + 1]! - right[p + 1]!)
    total += Math.abs(left[p + 2]! - right[p + 2]!)
  }
  return total / (3 * a.width * a.height)
}

function luma(rgba: Rgba): Float64Array {
  const opaque = composite(rgba).data
  const lightness = new Float64Array(rgba.width * rgba.height)
  for (let p = 0; p < lightness.length; p++) {
    const i = p * 4
    lightness[p] = 0.299 * opaque[i]! + 0.587 * opaque[i + 1]! + 0.114 * opaque[i + 2]!
  }
  return lightness
}

function windowStarts(length: number, size: number): number[] {
  const last = length - size
  const starts: number[] = []
  for (let i = 0; i < last; i += 4) starts.push(i)
  starts.push(last)
  return starts
}

export function ssim(a: Rgba, b: Rgba): number {
  checkDimensions(a, b)
  const { width, height } = a
  const left = luma(a)
  const right = luma(b)
  const w = Math.min(width, 8)
  const h = Math.min(height, 8)
  const columns = windowStarts(width, w)
  const rows = windowStarts(height, h)
  const n = w * h
  const sampleDivisor = Math.max(1, n - 1)
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  let total = 0
  for (const top of rows) {
    for (const x of columns) {
      let sumA = 0
      let sumB = 0
      let sumAA = 0
      let sumBB = 0
      let sumAB = 0
      for (let y = top; y < top + h; y++) {
        const start = y * width + x
        for (let p = start; p < start + w; p++) {
          const va = left[p]!
          const vb = right[p]!
          sumA += va
          sumB += vb
          sumAA += va * va
          sumBB += vb * vb
          sumAB += va * vb
        }
      }
      const meanA = sumA / n
      const meanB = sumB / n
      const varianceA = (sumAA - sumA * meanA) / sampleDivisor
      const varianceB = (sumBB - sumB * meanB) / sampleDivisor
      const covariance = (sumAB - sumA * meanB) / sampleDivisor
      total +=
        ((2 * meanA * meanB + c1) * (2 * covariance + c2)) /
        ((meanA ** 2 + meanB ** 2 + c1) * (varianceA + varianceB + c2))
    }
  }
  return total / (columns.length * rows.length)
}

export function countNodes(result: TraceResult): number {
  let count = 0
  for (const shape of result.shapes) {
    if (shape.shape) continue
    for (const path of shape.subpaths) {
      for (const cmd of path) {
        if (cmd.type !== 'Z') count++
      }
    }
  }
  return count
}

export function downscale(rgba: Rgba, longEdge: number): Rgba {
  const longest = Math.max(rgba.width, rgba.height)
  if (longest <= longEdge) return rgba
  const scale = longEdge / longest
  const width = Math.max(1, Math.round(rgba.width * scale))
  const height = Math.max(1, Math.round(rgba.height * scale))
  const area = (rgba.width / width) * (rgba.height / height)
  const source = rgba.data
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const top = (y * rgba.height) / height
    const bottom = ((y + 1) * rgba.height) / height
    for (let x = 0; x < width; x++) {
      const left = (x * rgba.width) / width
      const right = ((x + 1) * rgba.width) / width
      let r = 0
      let g = 0
      let b = 0
      let alpha = 0
      for (let sy = Math.floor(top); sy < bottom; sy++) {
        const vertical = Math.min(bottom, sy + 1) - Math.max(top, sy)
        for (let sx = Math.floor(left); sx < right; sx++) {
          const weight = vertical * (Math.min(right, sx + 1) - Math.max(left, sx))
          const p = (sy * rgba.width + sx) * 4
          // Average premultiplied colours so transparent pixels cannot tint their neighbours.
          const covered = source[p + 3]! * weight
          r += source[p]! * covered
          g += source[p + 1]! * covered
          b += source[p + 2]! * covered
          alpha += covered
        }
      }
      const p = (y * width + x) * 4
      if (alpha > 0) {
        data[p] = r / alpha
        data[p + 1] = g / alpha
        data[p + 2] = b / alpha
      }
      data[p + 3] = alpha / area
    }
  }
  return { width, height, data }
}
