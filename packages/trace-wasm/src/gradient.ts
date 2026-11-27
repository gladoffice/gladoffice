// SPDX-License-Identifier: Apache-2.0
// Detects and fits linear or circular gradients in smooth regions of a picture.
import { deltaE, srgbToOklab } from './oklab'
import { NO_REGION, regionsOf } from './regions'
import { NONE, type Gradient, type LabelMap, type Rgb, type Rgba, type Stop } from './types'

export interface GradientRegion {
  /** 1 for the region's pixels, width x height */
  mask: Uint8Array
  /** Mean color */
  color: Rgb
  gradient: Gradient
  /** RMS color error of the fit, 0–255 */
  error: number
}

const MIN_RANGE = 24
const MAX_ERROR = 4
const CURVE_BINS = 96
/** neighbouring bands of a ramp differ by at most this ΔE */
const RAMP_STEP = 20
/** a ramp's gradient may miss its pixels by this RMS error (0–255) */
const RAMP_ERROR = 6

function colorsClose(data: Uint8ClampedArray, a: number, b: number, limit: number): boolean {
  return (
    Math.abs(data[a]! - data[b]!) <= limit &&
    Math.abs(data[a + 1]! - data[b + 1]!) <= limit &&
    Math.abs(data[a + 2]! - data[b + 2]!) <= limit
  )
}

function smoothPixel({ width, height, data }: Rgba, smooth: Uint8ClampedArray, pixel: number) {
  if (smooth[pixel + 3]) return
  const x = (pixel / 4) % width
  const y = Math.floor(pixel / 4 / width)
  let r = 0
  let g = 0
  let b = 0
  let count = 0
  // Average only similar neighbors to keep the blur from crossing hard edges.
  const left = Math.max(x - 1, 0) * 4
  const right = Math.min(x + 1, width - 1) * 4
  const start = Math.max(y - 1, 0) * width * 4
  const end = Math.min(y + 1, height - 1) * width * 4
  for (let row = start; row <= end; row += width * 4) {
    for (let i = row + left; i <= row + right; i += 4) {
      if (data[i + 3]! < 128 || !colorsClose(data, pixel, i, 12)) continue
      r += data[i]!
      g += data[i + 1]!
      b += data[i + 2]!
      count++
    }
  }
  smooth[pixel] = r / count
  smooth[pixel + 1] = g / count
  smooth[pixel + 2] = b / count
  smooth[pixel + 3] = 1
}

interface RegionStats {
  color: Rgb
  flatError: number
  cx: number
  cy: number
  angle: number
  affineEnergy: number
  left: number
  top: number
  right: number
  bottom: number
}

function hasColorRange(data: Uint8ClampedArray, pixels: Uint32Array): boolean {
  let minR = 255
  let minG = 255
  let minB = 255
  let maxR = 0
  let maxG = 0
  let maxB = 0
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]! * 4
    minR = Math.min(minR, data[p]!)
    minG = Math.min(minG, data[p + 1]!)
    minB = Math.min(minB, data[p + 2]!)
    maxR = Math.max(maxR, data[p]!)
    maxG = Math.max(maxG, data[p + 1]!)
    maxB = Math.max(maxB, data[p + 2]!)
    if (maxR - minR >= MIN_RANGE || maxG - minG >= MIN_RANGE || maxB - minB >= MIN_RANGE)
      return true
  }
  return false
}

function dominantAngle(xx: number, yy: number, xy: number): number {
  return Math.atan2(2 * xy, xx - yy) / 2
}

function regionStats({ width, data }: Rgba, pixels: Uint32Array): RegionStats | undefined {
  if (!hasColorRange(data, pixels)) return undefined
  let left = width
  let top = Infinity
  let right = 0
  let bottom = 0
  let sumX = 0
  let sumY = 0
  let sumXX = 0
  let sumYY = 0
  let sumXY = 0
  let sumColorSquared = 0
  const color: Rgb = [0, 0, 0]
  const colorX: Rgb = [0, 0, 0]
  const colorY: Rgb = [0, 0, 0]
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]!
    const x = (p % width) + 0.5
    const y = Math.floor(p / width) + 0.5
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    sumX += x
    sumY += y
    sumXX += x * x
    sumYY += y * y
    sumXY += x * y
    const r = data[p * 4]!
    const g = data[p * 4 + 1]!
    const b = data[p * 4 + 2]!
    color[0] += r
    color[1] += g
    color[2] += b
    colorX[0] += r * x
    colorX[1] += g * x
    colorX[2] += b * x
    colorY[0] += r * y
    colorY[1] += g * y
    colorY[2] += b * y
    sumColorSquared += r * r + g * g + b * b
  }

  const count = pixels.length
  const cx = sumX / count
  const cy = sumY / count
  const xx = sumXX - sumX * cx
  const yy = sumYY - sumY * cy
  const xy = sumXY - sumX * cy
  const determinant = xx * yy - xy * xy
  let slopeXX = 0
  let slopeYY = 0
  let slopeXY = 0
  let affineEnergy = 0
  for (let c = 0; c < 3; c++) {
    const xc = colorX[c]! - color[c]! * cx
    const yc = colorY[c]! - color[c]! * cy
    const dx = determinant > 0 ? (xc * yy - yc * xy) / determinant : xc / (xx || 1)
    const dy = determinant > 0 ? (yc * xx - xc * xy) / determinant : yc / (yy || 1)
    slopeXX += dx * dx
    slopeYY += dy * dy
    slopeXY += dx * dy
    affineEnergy += dx * xc + dy * yc
    color[c] = color[c]! / count
  }
  // Principal axis of the three least-squares color slopes.
  const angle = dominantAngle(slopeXX, slopeYY, slopeXY)
  const flatError = Math.sqrt((sumColorSquared / count - color.reduce((s, c) => s + c * c, 0)) / 3)
  return {
    color,
    flatError,
    cx,
    cy,
    angle,
    affineEnergy,
    left,
    right,
    top,
    bottom,
  }
}

function localAngle({ width, data }: Rgba, pixels: Uint32Array, labels: Uint32Array) {
  const label = labels[pixels[0]!]!
  const stride = Math.ceil(pixels.length / 4096)
  const span = 3
  const rows = span * width
  let xx = 0
  let yy = 0
  let xy = 0
  for (let i = 0; i < pixels.length; i += stride) {
    const p = pixels[i]!
    const x = p % width
    const across =
      x >= span && x < width - span && labels[p - span] === label && labels[p + span] === label
    const down = labels[p - rows] === label && labels[p + rows] === label
    for (let c = 0; c < 3; c++) {
      const dx = across ? data[(p + span) * 4 + c]! - data[(p - span) * 4 + c]! : 0
      const dy = down ? data[(p + rows) * 4 + c]! - data[(p - rows) * 4 + c]! : 0
      xx += dx * dx
      yy += dy * dy
      xy += dx * dy
    }
  }
  if (Math.hypot(xx - yy, 2 * xy) > 0.8 * (xx + yy)) return dominantAngle(xx, yy, xy)
}

interface CurveFit {
  stops: Stop[]
  error: number
}

interface CurveSamples {
  sums: Float64Array
  energy: number
  count: number
}

const MOMENTS = 9

function addSample(
  sums: Float64Array,
  bin: number,
  t: number,
  colors: Uint8ClampedArray | Float64Array,
  pixel: number,
): number {
  sums[bin] = sums[bin]! + 1
  sums[bin + 1] = sums[bin + 1]! + t
  sums[bin + 2] = sums[bin + 2]! + t * t
  let energy = 0
  for (let c = 0; c < 3; c++) {
    const value = colors[pixel + c]!
    sums[bin + 3 + c] = sums[bin + 3 + c]! + value
    sums[bin + 6 + c] = sums[bin + 6 + c]! + t * value
    energy += value * value
  }
  return energy
}

// Squared color energy explained by a straight line fitted independently in this bin.
function linearEnergy(sums: Float64Array, bin: number): number {
  const weight = sums[bin]!
  if (!weight) return 0
  const position = sums[bin + 1]!
  const mean = position / weight
  const variance = sums[bin + 2]! - position * mean
  let energy = 0
  for (let c = 0; c < 3; c++) {
    const color = sums[bin + 3 + c]!
    energy += (color * color) / weight
    if (variance > 1e-9) energy += (sums[bin + 6 + c]! - color * mean) ** 2 / variance
  }
  return energy
}

function fitStopColors(
  { sums, energy, count }: CurveSamples,
  offsets: number[],
): CurveFit | undefined {
  const size = offsets.length
  const diagonal = new Float64Array(size)
  const adjacent = new Float64Array(size - 1)
  const target: Rgb[] = offsets.map(() => [0, 0, 0])
  for (let i = 0; i < size - 1; i++) {
    const left = offsets[i]!
    const right = offsets[i + 1]!
    const from = Math.round(left * CURVE_BINS) * MOMENTS
    const to = Math.round(right * CURVE_BINS) * MOMENTS
    const span = right - left
    const weight = sums[to]! - sums[from]!
    if (!weight) continue
    const position = sums[to + 1]! - sums[from + 1]!
    const positionSquared = sums[to + 2]! - sums[from + 2]!
    // Convert interval sums to the local interpolation weight t in [0, 1].
    const sumT = (position - left * weight) / span
    const sumTT = (positionSquared - 2 * left * position + left * left * weight) / (span * span)
    diagonal[i] = diagonal[i]! + weight - 2 * sumT + sumTT
    adjacent[i] = sumT - sumTT
    diagonal[i + 1] = diagonal[i + 1]! + sumTT
    for (let c = 0; c < 3; c++) {
      const sumColor = sums[to + 3 + c]! - sums[from + 3 + c]!
      const sumTColor = (sums[to + 6 + c]! - sums[from + 6 + c]! - left * sumColor) / span
      target[i]![c] = target[i]![c]! + sumColor - sumTColor
      target[i + 1]![c] = target[i + 1]![c]! + sumTColor
    }
  }

  // Each sample touches two neighboring stops, so the normal matrix is tridiagonal.
  const pivots = diagonal.slice()
  const colors: Rgb[] = target.map((color) => [...color])
  for (let i = 0; i < size - 1; i++) {
    if (pivots[i]! <= 1e-9) return undefined
    const factor = adjacent[i]! / pivots[i]!
    pivots[i + 1] = pivots[i + 1]! - factor * adjacent[i]!
    const current = colors[i]!
    const next = colors[i + 1]!
    for (let c = 0; c < 3; c++) next[c] = next[c]! - factor * current[c]!
  }
  for (let i = size - 1; i >= 0; i--) {
    if (pivots[i]! <= 1e-9) return undefined
    const current = colors[i]!
    const next = colors[i + 1]
    for (let c = 0; c < 3; c++) {
      const correction = next ? adjacent[i]! * next[c]! : 0
      current[c] = (current[c]! - correction) / pivots[i]!
    }
  }
  const stops = offsets.map((offset, i) => {
    const color = colors[i]!
    for (let c = 0; c < 3; c++) color[c] = Math.max(0, Math.min(255, Math.round(color[c]!)))
    return { offset, color }
  })
  // Evaluate the residual from the same sums after rounding to sRGB stops.
  let squaredError = energy
  for (let i = 0; i < size; i++) {
    const color = stops[i]!.color
    const next = stops[i + 1]?.color
    for (let c = 0; c < 3; c++) {
      const value = color[c]!
      squaredError += diagonal[i]! * value * value - 2 * target[i]![c]! * value
      if (next) squaredError += 2 * adjacent[i]! * value * next[c]!
    }
  }
  return { stops, error: Math.sqrt(Math.max(0, squaredError) / (3 * count)) }
}

function refineStops(samples: CurveSamples, fit: CurveFit): CurveFit {
  const offsets = fit.stops.map((stop) => stop.offset)
  for (let pass = 0; pass < 3 && fit.error > 1; pass++) {
    const before = fit.error
    for (let j = 1; j < offsets.length - 1; j++) {
      let best = offsets[j]!
      const from = Math.round(offsets[j - 1]! * CURVE_BINS) + 1
      const to = Math.round(offsets[j + 1]! * CURVE_BINS)
      for (let i = from; i < to; i++) {
        const position = i / CURVE_BINS
        if (position === best) continue
        offsets[j] = position
        const trial = fitStopColors(samples, offsets)
        if (trial && trial.error < fit.error) {
          fit = trial
          best = position
        }
      }
      offsets[j] = best
    }
    if (before - fit.error < 0.15) break
  }
  return fit
}

function fitCurve(
  data: Uint8ClampedArray,
  pixels: Uint32Array,
  positions: Float64Array,
  from: number,
  to: number,
  flatError: number,
  maxError: number,
): CurveFit | undefined {
  if (from === to) return undefined
  // Each bin stores the count, position and position squared, RGB sums, and position times RGB.
  const sums = new Float64Array((CURVE_BINS + 1) * MOMENTS)
  const count = Math.min(8192, pixels.length)
  const step = pixels.length / count
  const maxRms = Math.min(maxError, flatError / 2)
  const span = to - from
  let energy = 0
  for (let i = 0; i < count; i++) {
    const sample = Math.floor(i * step)
    const t = (positions[sample]! - from) / span
    const bucket = Math.min(CURVE_BINS - 1, Math.floor(t * CURVE_BINS))
    const bin = (bucket + 1) * MOMENTS
    const u = t * CURVE_BINS - bucket
    energy += addSample(sums, bin, u, data, pixels[sample]! * 4)
  }
  // Bound the error using separate lines in each bin, then build prefix sums in global coordinates.
  let unexplained = energy
  for (let bucket = 0; bucket < CURVE_BINS; bucket++) {
    const bin = (bucket + 1) * MOMENTS
    const weight = sums[bin]!
    const position = sums[bin + 1]!
    const positionSquared = sums[bin + 2]!
    unexplained -= linearEnergy(sums, bin)
    sums[bin + 1] = (bucket * weight + position) / CURVE_BINS
    sums[bin + 2] =
      (bucket * bucket * weight + 2 * bucket * position + positionSquared) / CURVE_BINS ** 2
    for (let c = 0; c < 3; c++)
      sums[bin + 6 + c] = (sums[bin + 6 + c]! + bucket * sums[bin + 3 + c]!) / CURVE_BINS
    for (let c = 0; c < MOMENTS; c++) sums[bin + c] = sums[bin + c]! + sums[bin + c - MOMENTS]!
  }
  // Allow for sampling variation before checking the fit against all the pixels.
  const sampleMaxRms = count < pixels.length ? maxRms + 0.25 : maxRms
  if (unexplained > 3 * count * sampleMaxRms ** 2 + 1e-5) return undefined

  const samples = { sums, energy, count }
  const endpoints = fitStopColors(samples, [0, 1])
  if (!endpoints) return undefined
  let fit = endpoints
  // Try each new breakpoint and keep the one that removes the most residual error.
  while (fit.stops.length < 5 && fit.error > 1) {
    let best = fit
    const offsets = fit.stops.map((stop) => stop.offset)
    let segment = 0
    for (let i = 1; i < CURVE_BINS; i++) {
      const position = i / CURVE_BINS
      while (position >= offsets[segment + 1]!) segment++
      if (position === offsets[segment]) continue
      const candidate = offsets.slice()
      candidate.splice(segment + 1, 0, position)
      const trial = fitStopColors(samples, candidate)
      if (trial && trial.error < best.error) best = trial
    }
    if (fit.error - best.error < 0.15) break
    // A new breakpoint can change where an earlier one fits best.
    fit = best.stops.length > 3 ? refineStops(samples, best) : best
  }

  const { stops } = fit
  const low: Rgb = [255, 255, 255]
  const high: Rgb = [0, 0, 0]
  for (const { color } of stops) {
    for (let c = 0; c < 3; c++) {
      low[c] = Math.min(low[c]!, color[c]!)
      high[c] = Math.max(high[c]!, color[c]!)
    }
  }
  if (!high.some((value, c) => value - low[c]! >= MIN_RANGE)) return undefined

  // Verify the actual output stops against every original pixel.
  let squaredError = 0
  const limit = 3 * pixels.length * maxRms ** 2
  for (let i = 0; i < pixels.length; i++) {
    const t = (positions[i]! - from) / span
    let segment = 0
    while (segment < stops.length - 2 && t > stops[segment + 1]!.offset) segment++
    const left = stops[segment]!
    const right = stops[segment + 1]!
    const u = (t - left.offset) / (right.offset - left.offset)
    const p = pixels[i]! * 4
    for (let c = 0; c < 3; c++) {
      const error = data[p + c]! - (left.color[c]! + (right.color[c]! - left.color[c]!) * u)
      squaredError += error * error
    }
    if (squaredError > limit) return undefined
  }
  return { stops, error: Math.sqrt(squaredError / (3 * pixels.length)) }
}

function radialCenter({ width, data }: Rgba, pixels: Uint32Array, stats: RegionStats) {
  const count = Math.min(1024, pixels.length)
  const samples = new Float64Array(count * 5)
  for (let i = 0; i < count; i++) {
    const p = pixels[Math.floor((i * pixels.length) / count)]!
    samples[i * 5] = (p % width) + 0.5
    samples[i * 5 + 1] = Math.floor(p / width) + 0.5
    for (let c = 0; c < 3; c++) samples[i * 5 + 2 + c] = data[p * 4 + c]!
  }

  const { left, right, top, bottom } = stats
  const ringCount = 8
  const rings = new Float64Array(ringCount * MOMENTS)
  const scale = ringCount / Math.hypot(right - left, bottom - top)
  let bestScore = -Infinity
  let cx = stats.cx
  let cy = stats.cy
  function check(x: number, y: number) {
    if (x < left || x > right || y < top || y > bottom) return
    rings.fill(0)
    for (let i = 0; i < samples.length; i += 5) {
      const dx = samples[i]! - x
      const dy = samples[i + 1]! - y
      const distance = Math.sqrt(dx * dx + dy * dy) * scale
      const ring = Math.min(ringCount - 1, Math.floor(distance))
      addSample(rings, ring * MOMENTS, distance - ring, samples, i + 2)
    }
    // Find the center whose colors are best explained by distance within the rings.
    let score = 0
    for (let bin = 0; bin < rings.length; bin += MOMENTS) score += linearEnergy(rings, bin)
    if (score > bestScore) {
      bestScore = score
      cx = x
      cy = y
    }
  }

  check(cx, cy)
  let stepX = (right - left) / 4
  let stepY = (bottom - top) / 4
  for (let y = 0; y <= 4; y++) {
    for (let x = 0; x <= 4; x++) check(left + x * stepX, top + y * stepY)
  }
  while (Math.max(stepX, stepY) > 0.5) {
    stepX /= 2
    stepY /= 2
    for (let pass = 0; pass < 2; pass++) {
      const x = cx
      const y = cy
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) if (dx || dy) check(x + dx * stepX, y + dy * stepY)
      }
      if (x === cx && y === cy) break
    }
  }
  return { cx, cy }
}

function fitGradient(
  rgba: Rgba,
  pixels: Uint32Array,
  labels: Uint32Array,
  stats: RegionStats,
  maxError = MAX_ERROR,
) {
  const { width, data } = rgba
  let { angle } = stats
  // Opposing slopes in a multi-stop gradient can cancel in the affine fit.
  if (stats.affineEnergy < (3 * pixels.length * stats.flatError ** 2) / 16) {
    angle = localAngle(rgba, pixels, labels) ?? angle
  }
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const positions = new Float64Array(pixels.length)
  let from = Infinity
  let to = -Infinity
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]!
    const position =
      ((p % width) + 0.5 - stats.cx) * dx + (Math.floor(p / width) + 0.5 - stats.cy) * dy
    positions[i] = position
    from = Math.min(from, position)
    to = Math.max(to, position)
  }
  const linear = fitCurve(data, pixels, positions, from, to, stats.flatError, maxError)
  if (linear) {
    const gradient: Gradient = {
      type: 'linear',
      x1: stats.cx + from * dx,
      y1: stats.cy + from * dy,
      x2: stats.cx + to * dx,
      y2: stats.cy + to * dy,
      stops: linear.stops,
    }
    return { gradient, error: linear.error }
  }

  const { cx, cy } = radialCenter(rgba, pixels, stats)
  let r = 0
  for (let i = 0; i < pixels.length; i++) {
    const p = pixels[i]!
    const x = (p % width) + 0.5 - cx
    const y = Math.floor(p / width) + 0.5 - cy
    const distance = Math.sqrt(x * x + y * y)
    positions[i] = distance
    r = Math.max(r, distance)
  }
  const radial = fitCurve(data, pixels, positions, 0, r, stats.flatError, maxError)
  if (!radial) return undefined
  const gradient: Gradient = { type: 'radial', cx, cy, r, stops: radial.stops }
  return { gradient, error: radial.error }
}

export function findGradientRegions(rgba: Rgba, options?: { minArea?: number }): GradientRegion[] {
  const { width, data } = rgba
  const size = width * rgba.height
  const minArea = options?.minArea ?? size * 0.003
  const smooth = new Uint8ClampedArray(data.length)
  const labels = new Uint32Array(size)
  const queue = new Uint32Array(size)
  const regions: GradientRegion[] = []
  let next = 0

  /**
   * The region of `seed` among the pixels labelled `from`: neighbours within `limit` a
   * channel join; with `soft`, so do neighbours within 12 whose locally smoothed colours are
   * within `limit` (JPEG noise). Returns a copy of its pixels.
   */
  function grow(seed: number, from: number, limit: number, soft: boolean): Uint32Array {
    const label = ++next
    labels[seed] = label
    queue[0] = seed
    let tail = 1
    const join = (pixel: number, neighbor: number) => {
      if (labels[neighbor] !== from) return
      const other = neighbor * 4
      if (data[other + 3]! < 128) return
      if (!colorsClose(data, pixel, other, limit)) {
        if (!soft || !colorsClose(data, pixel, other, 12)) return
        smoothPixel(rgba, smooth, pixel)
        smoothPixel(rgba, smooth, other)
        if (!colorsClose(smooth, pixel, other, limit)) return
      }
      labels[neighbor] = label
      queue[tail++] = neighbor
    }
    for (let head = 0; head < tail; head++) {
      const current = queue[head]!
      const x = current % width
      const pixel = current * 4
      if (x > 0) join(pixel, current - 1)
      if (x + 1 < width) join(pixel, current + 1)
      if (current >= width) join(pixel, current - width)
      if (current + width < size) join(pixel, current + width)
    }
    return queue.slice(0, tail)
  }

  function accept(pixels: Uint32Array): boolean {
    const stats = regionStats(rgba, pixels)
    if (!stats) return false
    const fit = fitGradient(rgba, pixels, labels, stats)
    if (!fit) return false
    const mask = new Uint8Array(size)
    for (const member of pixels) mask[member] = 1
    regions.push({ mask, color: stats.color, ...fit })
    return true
  }

  for (let p = 0; p < size; p++) {
    if (labels[p] || data[p * 4 + 3]! < 128) continue
    const pixels = grow(p, 0, 4, true)
    if (pixels.length < minArea || accept(pixels) || pixels.length < 4 * minArea) continue
    // A large region that fits no one gradient may be two that meet at a faint edge (a
    // highlight over a background ramp): split it at finer steps and fit the parts.
    const parent = labels[p]!
    for (const q of pixels) {
      if (labels[q] !== parent) continue
      const part = grow(q, parent, 2, false)
      if (part.length >= minArea) accept(part)
    }
  }
  return regions
}

/**
 * Gradients from the palette's bands (docs/spec/svg-editor.md, Trace image): neighbouring
 * colour regions that together fit one linear or radial gradient (a monotonic ramp) merge
 * into one region with a colour of its own, filled with that gradient. Pairs are tried from
 * the closest colours; a merge stays only when the fit's error is small. Returns the new map
 * and the gradient of each new palette index.
 */
export function mergeRamps(
  map: LabelMap,
  rgba: Rgba,
): { map: LabelMap; gradients: Map<number, Gradient> } {
  const { width, height, labels: colorLabels, palette } = map
  const size = width * height
  const regions = regionsOf(map)
  const count = regions.color.length
  // pixels of each region, by a counting sort
  const start = new Uint32Array(count + 1)
  for (let p = 0; p < size; p++)
    if (regions.labels[p] !== NO_REGION) start[regions.labels[p]! + 1]!++
  for (let r = 0; r < count; r++) start[r + 1]! += start[r]!
  const order = new Uint32Array(start[count]!)
  const fill = start.slice(0, count)
  for (let p = 0; p < size; p++) {
    const r = regions.labels[p]!
    if (r !== NO_REGION) order[fill[r]!++] = p
  }
  // neighbouring regions, with the colour distance between them
  const pairs = new Map<number, number>()
  for (let p = 0; p < size; p++) {
    const a = regions.labels[p]!
    if (a === NO_REGION) continue
    for (const q of [p % width < width - 1 ? p + 1 : -1, p + width < size ? p + width : -1]) {
      const b = q < 0 ? NO_REGION : regions.labels[q]!
      if (b === NO_REGION || b === a) continue
      pairs.set(Math.min(a, b) * count + Math.max(a, b), 0)
    }
  }
  const lab = palette.map((c) => srgbToOklab(...c))
  const candidates = [...pairs.keys()]
    .map((key) => {
      const a = Math.floor(key / count)
      const b = key % count
      return { a, b, d: deltaE(lab[regions.color[a]!]!, lab[regions.color[b]!]!) }
    })
    .filter(({ d }) => d <= RAMP_STEP)
    .sort((x, y) => x.d - y.d)

  const group = Int32Array.from({ length: count }, (_, r) => r)
  const root = (r: number): number => (group[r] === r ? r : (group[r] = root(group[r]!)))
  const members = new Map<number, Uint32Array>()
  const pixelsOf = (r: number) => members.get(r) ?? order.subarray(start[r]!, start[r + 1]!)
  const fits = new Map<number, { gradient: Gradient; color: Rgb }>()
  const marks = new Uint32Array(size)
  let mark = 0
  const minArea = size * 0.003
  for (const { a, b } of candidates) {
    const ra = root(a)
    const rb = root(b)
    if (ra === rb) continue
    const left = pixelsOf(ra)
    const right = pixelsOf(rb)
    if (left.length + right.length < minArea) continue
    const pixels = new Uint32Array(left.length + right.length)
    pixels.set(left)
    pixels.set(right, left.length)
    mark++
    for (const p of pixels) marks[p] = mark
    const stats = regionStats(rgba, pixels)
    const fit = stats && fitGradient(rgba, pixels, marks, stats, RAMP_ERROR)
    if (!stats || !fit) continue
    group[rb] = ra
    members.set(ra, pixels)
    members.delete(rb)
    fits.delete(rb)
    fits.set(ra, { gradient: fit.gradient, color: stats.color })
  }
  if (fits.size === 0) return { map, gradients: new Map() }
  const labels = new Uint8Array(colorLabels)
  const next = [...palette]
  const gradients = new Map<number, Gradient>()
  for (const [r, { gradient, color }] of fits) {
    if (next.length >= NONE) break
    const index = next.length
    next.push(color.map(Math.round) as Rgb)
    gradients.set(index, gradient)
    for (const p of pixelsOf(r)) labels[p] = index
  }
  return { map: { ...map, labels, palette: next }, gradients }
}
