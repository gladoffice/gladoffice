// SPDX-License-Identifier: Apache-2.0
// Denoise pictures for tracing and recover ink from unevenly lit paper.
import type { ImageKind, Rgba } from './types'

function insertSample(samples: Uint8Array, index: number, value: number): void {
  while (index > 0 && samples[index - 1]! > value) {
    samples[index] = samples[index - 1]!
    index--
  }
  samples[index] = value
}

function sameColor(data: Uint8ClampedArray, p: number, q: number): boolean {
  return (
    data[q + 3]! >= 128 &&
    data[p] === data[q] &&
    data[p + 1] === data[q + 1] &&
    data[p + 2] === data[q + 2]
  )
}

function similarPixel({ width, height, data }: Rgba, p: number, x: number, y: number): boolean {
  if (x < 0 || x >= width || y < 0 || y >= height) return false
  const q = (y * width + x) * 4
  return (
    data[q + 3]! >= 128 &&
    Math.abs(data[p]! - data[q]!) +
      Math.abs(data[p + 1]! - data[q + 1]!) +
      Math.abs(data[p + 2]! - data[q + 2]!) <
      24
  )
}

function similarWidth(
  rgba: Rgba,
  p: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  limit: number,
): number {
  let count = 1
  for (let d = 1; count <= limit && similarPixel(rgba, p, x - d * dx, y - d * dy); d++) count++
  for (let d = 1; count <= limit && similarPixel(rgba, p, x + d * dx, y + d * dy); d++) count++
  return count
}

function thinAcross(rgba: Rgba, p: number, x: number, y: number, dx: number, dy: number): boolean {
  if (dx && dy)
    return similarWidth(rgba, p, x, y, 1, 0, 3) <= 3 && similarWidth(rgba, p, x, y, 0, 1, 3) <= 3
  return similarWidth(rgba, p, x, y, -dy, dx, 2) <= 2
}

const LINE_DIRECTIONS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const

function hasThinRun(rgba: Rgba, p: number, x: number, y: number): boolean {
  const rowWidth = similarWidth(rgba, p, x, y, 1, 0, 3)
  const columnWidth = similarWidth(rgba, p, x, y, 0, 1, 3)
  // A two-pixel diagonal crosses up to three samples in a row or column.
  const diagonalFits = rowWidth <= 3 && columnWidth <= 3
  if (rowWidth > 2 && columnWidth > 2 && !diagonalFits) return false
  for (const [dx, dy] of LINE_DIRECTIONS) {
    if ((dx === 0 && rowWidth > 2) || (dy === 0 && columnWidth > 2) || (dx && dy && !diagonalFits))
      continue
    const before = similarPixel(rgba, p, x - dx, y - dy)
    const after = similarPixel(rgba, p, x + dx, y + dy)
    if (before && after) return true
    if (!before && !after) continue
    // At an endpoint, measure width at the middle of the run to reject bumps on wide regions.
    const side = before ? -1 : 1
    if (
      similarPixel(rgba, p, x + 2 * side * dx, y + 2 * side * dy) &&
      thinAcross(rgba, p, x + side * dx, y + side * dy, dx, dy)
    )
      return true
  }
  return false
}

/**
 * A dot: a corner of a 2 x 2 block of its colour with no more than a 3 x 3 block's worth of
 * its colour around it (a 5 x 5 window), so the median keeps an i-dot or a full stop but
 * still trims the anti-aliased tip of a large shape.
 */
function inBlock(rgba: Rgba, p: number, x: number, y: number): boolean {
  let corner = false
  for (const dx of [-1, 1])
    for (const dy of [-1, 1])
      corner ||=
        similarPixel(rgba, p, x + dx, y) &&
        similarPixel(rgba, p, x, y + dy) &&
        similarPixel(rgba, p, x + dx, y + dy)
  if (!corner) return false
  let like = 0
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) if ((dx || dy) && similarPixel(rgba, p, x + dx, y + dy)) like++
  return like <= 8
}

export function median3(rgba: Rgba): Rgba {
  const { width, height, data } = rgba
  const out = data.slice()
  const red = new Uint8Array(9)
  const green = new Uint8Array(9)
  const blue = new Uint8Array(9)
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 1)
    const bottom = Math.min(height - 1, y + 1)
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      if (data[p + 3]! < 128) continue
      // Five matching pixels already determine all three medians in a nine-pixel window.
      if (
        x > 0 &&
        x + 1 < width &&
        y > 0 &&
        y + 1 < height &&
        sameColor(data, p, p - 4) &&
        sameColor(data, p, p + 4) &&
        sameColor(data, p, p - 4 * width) &&
        sameColor(data, p, p + 4 * width)
      )
        continue
      const left = Math.max(0, x - 1)
      const right = Math.min(width - 1, x + 1)
      let n = 0
      for (let row = top; row <= bottom; row++) {
        const end = (row * width + right) * 4
        for (let q = (row * width + left) * 4; q <= end; q += 4) {
          if (data[q + 3]! < 128) continue
          insertSample(red, n, data[q]!)
          insertSample(green, n, data[q + 1]!)
          insertSample(blue, n, data[q + 2]!)
          n++
        }
      }
      const middle = n >> 1
      if (red[middle] === data[p] && green[middle] === data[p + 1] && blue[middle] === data[p + 2])
        continue
      if (hasThinRun(rgba, p, x, y) || inBlock(rgba, p, x, y)) continue
      out[p] = red[middle]!
      out[p + 1] = green[middle]!
      out[p + 2] = blue[middle]!
    }
  }
  return { ...rgba, data: out }
}

export function bilateral(rgba: Rgba, sigmaSpace: number, sigmaRange: number): Rgba {
  if (sigmaSpace <= 0 || sigmaRange <= 0) return rgba
  const { width, height, data } = rgba
  const out = data.slice()
  const radius = Math.ceil(2 * sigmaSpace)
  const span = Int32Array.from({ length: radius + 1 }, (_, dy) =>
    Math.floor(Math.sqrt(radius * radius - dy * dy)),
  )
  const spatial = Float64Array.from({ length: radius * radius + 1 }, (_, sq) =>
    Math.exp(-sq / (2 * sigmaSpace ** 2)),
  )
  const range = Float64Array.from({ length: 3 * 255 ** 2 + 1 }, (_, sq) =>
    Math.exp(-sq / (2 * sigmaRange ** 2)),
  )
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height - 1, y + radius)
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      if (data[p + 3]! < 128) continue
      const r = data[p]!
      const g = data[p + 1]!
      const b = data[p + 2]!
      let weight = 0
      let red = 0
      let green = 0
      let blue = 0
      for (let row = top; row <= bottom; row++) {
        const dy = row - y
        const vertical = dy * dy
        const across = span[Math.abs(dy)]!
        const left = Math.max(0, x - across)
        const right = Math.min(width - 1, x + across)
        let q = (row * width + left) * 4
        for (let col = left; col <= right; col++, q += 4) {
          if (data[q + 3]! < 128) continue
          const dr = data[q]! - r
          const dg = data[q + 1]! - g
          const db = data[q + 2]! - b
          const dx = col - x
          const w = spatial[vertical + dx * dx]! * range[dr * dr + dg * dg + db * db]!
          weight += w
          red += w * dr
          green += w * dg
          blue += w * db
        }
      }
      out[p] = r + red / weight
      out[p + 1] = g + green / weight
      out[p + 2] = b + blue / weight
    }
  }
  return { ...rgba, data: out }
}

export function meanShift(
  rgba: Rgba,
  spatialRadius: number,
  colorRadius: number,
  iterations = 3,
): Rgba {
  const { width, height, data } = rgba
  const out = data.slice()
  const radius = Math.floor(spatialRadius)
  const rangeSquared = colorRadius ** 2
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height - 1, y + radius)
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      if (data[p + 3]! < 128) continue
      const left = Math.max(0, x - radius)
      const right = Math.min(width - 1, x + radius)
      let r = data[p]!
      let g = data[p + 1]!
      let b = data[p + 2]!
      for (let i = 0; i < iterations; i++) {
        let n = 0
        let red = 0
        let green = 0
        let blue = 0
        let farthestInside = 0
        let nearestOutside = Infinity
        for (let row = top; row <= bottom; row++) {
          const end = (row * width + right) * 4
          for (let q = (row * width + left) * 4; q <= end; q += 4) {
            if (data[q + 3]! < 128) continue
            const dr = data[q]! - r
            const dg = data[q + 1]! - g
            const db = data[q + 2]! - b
            const squaredDistance = dr * dr + dg * dg + db * db
            if (squaredDistance > rangeSquared) {
              nearestOutside = Math.min(nearestOutside, squaredDistance)
              continue
            }
            farthestInside = Math.max(farthestInside, squaredDistance)
            n++
            red += dr
            green += dg
            blue += db
          }
        }
        if (n === 0) break
        red /= n
        green /= n
        blue /= n
        r += red
        g += green
        b += blue
        const movement = Math.sqrt(red * red + green * green + blue * blue)
        if (movement < 0.5) break
        // Another iteration gives the same mean if no sample can cross the colour radius.
        if (
          Math.sqrt(farthestInside) + movement <= colorRadius &&
          Math.sqrt(nearestOutside) - movement > colorRadius
        )
          break
      }
      out[p] = r
      out[p + 1] = g
      out[p + 2] = b
    }
  }
  return { ...rgba, data: out }
}

function grey(r: number, g: number, b: number): number {
  return (299 * r + 587 * g + 114 * b) / 1000
}

function paperSamples(
  { width, height, data }: Rgba,
  step: number,
  cols: number,
  rows: number,
): Float32Array {
  const samples = new Float32Array(cols * rows)
  for (let row = 0; row < rows; row++) {
    const bottom = Math.min(height, (row + 1) * step)
    for (let col = 0; col < cols; col++) {
      const right = Math.min(width, (col + 1) * step)
      let sum = 0
      let count = 0
      for (let y = row * step; y < bottom; y++) {
        const end = (y * width + right) * 4
        for (let q = (y * width + col * step) * 4; q < end; q += 4) {
          if (data[q + 3]! < 128) continue
          sum += grey(data[q]!, data[q + 1]!, data[q + 2]!)
          count++
        }
      }
      samples[row * cols + col] = count > 0 ? sum / count : 255
    }
  }
  return samples
}

function paperFilter(
  input: Float32Array,
  out: Float32Array,
  width: number,
  height: number,
  radius: number,
  horizontal: boolean,
  operation: 'max' | 'min' | 'mean',
): void {
  const stride = horizontal ? 1 : width
  const size = horizontal ? width : height
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const coord = horizontal ? x : y
      const before = Math.min(coord, radius)
      const after = Math.min(size - 1 - coord, radius)
      const end = p + after * stride
      let value = operation === 'min' ? 255 : 0
      for (let q = p - before * stride; q <= end; q += stride) {
        const sample = input[q]!
        if (operation === 'max') value = Math.max(value, sample)
        else if (operation === 'min') value = Math.min(value, sample)
        else value += sample
      }
      out[p] = operation === 'mean' ? value / (before + after + 1) : value
    }
  }
}

export function flatField(rgba: Rgba, kernel: number): Rgba {
  const { width, height, data } = rgba
  const step = Math.max(1, Math.floor(kernel / 12))
  const cols = Math.ceil(width / step)
  const rows = Math.ceil(height / step)
  const radius = Math.floor(kernel / (2 * step))
  const paper = paperSamples(rgba, step, cols, rows)
  const scratch = new Float32Array(paper.length)
  paperFilter(paper, scratch, cols, rows, radius, true, 'max')
  paperFilter(scratch, paper, cols, rows, radius, false, 'max')
  paperFilter(paper, scratch, cols, rows, radius, true, 'min')
  paperFilter(scratch, paper, cols, rows, radius, false, 'min')
  const blur = Math.ceil(radius / 2)
  paperFilter(paper, scratch, cols, rows, blur, true, 'mean')
  paperFilter(scratch, paper, cols, rows, blur, false, 'mean')

  const out = data.slice()
  for (let y = 0; y < height; y++) {
    const row = Math.max(0, Math.min(rows - 1, (y + 0.5) / step - 0.5))
    const y0 = Math.floor(row)
    const y1 = Math.min(rows - 1, y0 + 1)
    const fy = row - y0
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      if (data[p + 3]! < 128) continue
      const col = Math.max(0, Math.min(cols - 1, (x + 0.5) / step - 0.5))
      const x0 = Math.floor(col)
      const x1 = Math.min(cols - 1, x0 + 1)
      const fx = col - x0
      const upper = paper[y0 * cols + x0]! * (1 - fx) + paper[y0 * cols + x1]! * fx
      const lower = paper[y1 * cols + x0]! * (1 - fx) + paper[y1 * cols + x1]! * fx
      const scale = 255 / Math.max(1, upper * (1 - fy) + lower * fy)
      out[p] = data[p]! * scale
      out[p + 1] = data[p + 1]! * scale
      out[p + 2] = data[p + 2]! * scale
    }
  }
  return { ...rgba, data: out }
}

export function adaptiveThreshold(
  { width, height, data }: Rgba,
  window: number,
  t: number,
): Uint8Array {
  const size = Math.max(1, Math.round(window || Math.min(width, height) / 8))
  const before = Math.floor(size / 2)
  const after = size - before
  const stride = width + 1
  const integral = new Float64Array(stride * (height + 1))
  const values = new Uint8Array(width * height)
  const mask = new Uint8Array(values.length)
  for (let y = 0; y < height; y++) {
    let rowSum = 0
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const p = index * 4
      const value =
        data[p + 3]! < 128 ? 255 : Math.round(grey(data[p]!, data[p + 1]!, data[p + 2]!))
      values[index] = value
      rowSum += value
      const q = y * stride + x + 1
      integral[q + stride] = integral[q]! + rowSum
    }
  }
  const fraction = (100 - t) / 100
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - before)
    const bottom = Math.min(height, y + after)
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (data[p * 4 + 3]! < 128) continue
      const left = Math.max(0, x - before)
      const right = Math.min(width, x + after)
      const sum =
        integral[bottom * stride + right]! -
        integral[bottom * stride + left]! -
        integral[top * stride + right]! +
        integral[top * stride + left]!
      if (values[p]! * (right - left) * (bottom - top) < sum * fraction) mask[p] = 1
    }
  }
  return mask
}

export function prepass(rgba: Rgba, kind: ImageKind): Rgba {
  switch (kind) {
    case 'flat':
      return median3(rgba)
    case 'illustration':
      return bilateral(rgba, 1.5, 20)
    case 'photo':
      return meanShift(bilateral(rgba, 2, 20), 2, 18)
    case 'lineart':
      return flatField(rgba, Math.max(3, Math.round(Math.min(rgba.width, rgba.height) / 8)))
  }
}
