// SPDX-License-Identifier: Apache-2.0
// A white highlight over a single linear ramp, fitted to the visible background bands.
import { fitOutline } from './centerline'
import { RampSamples, regionStats } from './gradient'
import { mae } from './metrics'
import { gradientSampler, rasterize } from './raster'
import type { Regions } from './regions'
import { convexHull, solveStep } from './shapes'
import type { LinearGradient, Rgb, Rgba, TraceResult } from './types'

type Plane = [number, number, number]
const white: Rgb = [255, 255, 255]

function opacity(plane: Plane, x: number, y: number) {
  return Math.max(0, Math.min(1, plane[0] + plane[1] * x + plane[2] * y))
}

/** Fit opacity = intercept + dx*x + dy*y to the samples with a measured highlight. */
function fadePlane(
  sample: Uint32Array,
  width: number,
  measure: (pixel: number, x: number, y: number) => [number, number] | undefined,
): Plane | undefined {
  const rows = Array.from({ length: 3 }, () => new Float64Array(4))
  let count = 0
  for (const p of sample) {
    const x = (p % width) + 0.5
    const y = Math.floor(p / width) + 0.5
    const value = measure(p, x, y)
    if (!value) continue
    const [alpha, weight] = value
    const basis = [1, x, y, alpha]
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++) rows[i]![j]! += weight * basis[i]! * basis[j]!
    count++
  }
  const plane: Plane = [0, 0, 0]
  if (count >= Math.max(6, sample.length * 0.02) && Number.isFinite(solveStep(rows, plane)))
    return plane
}

function fitShine(rgba: Rgba, pixels: Uint32Array, sample: Uint32Array) {
  const { width, data } = rgba
  const stats = regionStats(rgba, sample, true)
  if (!stats) return
  const ux = Math.cos(stats.angle)
  const uy = Math.sin(stats.angle)
  const project = (x: number, y: number) => (x - stats.cx) * ux + (y - stats.cy) * uy
  let lo = Infinity
  let hi = -Infinity
  for (const p of pixels) {
    const t = project((p % width) + 0.5, Math.floor(p / width) + 0.5)
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
  }
  if (hi <= lo) return
  const position = (x: number, y: number) => (project(x, y) - lo) / (hi - lo)
  const darkness = (p: number) => 765 - data[p * 4]! - data[p * 4 + 1]! - data[p * 4 + 2]!

  // Along an equal-ramp line only the opacity varies. Seed the plane from bands
  // with a plateau of bare pixels at the dark end. A fully covered corner has none.
  const bins = Array.from({ length: 32 }, () => [] as number[])
  const bin = (x: number, y: number) => Math.min(31, Math.floor(32 * position(x, y)))
  for (const p of sample)
    bins[bin((p % width) + 0.5, Math.floor(p / width) + 0.5)]!.push(darkness(p))
  const bare = bins.map((values) => {
    values.sort((a, b) => a - b)
    const dark = values[Math.floor(values.length * 0.95)]!
    return values[Math.floor(values.length * 0.75)]! > dark * 0.982 ? dark : 0
  })
  let fade = fadePlane(sample, width, (p, x, y) => {
    const level = bare[bin(x, y)]!
    const a = 1 - darkness(p) / level
    if (level && a > 0.05) return [a, 1]
  })
  if (!fade) return

  let ground: LinearGradient
  let at: ReturnType<typeof gradientSampler> | undefined
  // Alternate the two least-squares fits. With a fixed fade, even bands entirely under
  // the shine constrain the ramp. The last fit includes every visible band pixel.
  for (let round = 0; ; round++) {
    const ramp = new RampSamples()
    for (const p of round === 2 ? pixels : sample) {
      const x = (p % width) + 0.5
      const y = Math.floor(p / width) + 0.5
      let a = opacity(fade, x, y)
      if (at && a > 0) {
        const [r, g, b] = at(x, y)
        if (darkness(p) >= (765 - r - g - b) * (1 - a / 2)) a = 0
      }
      ramp.add(position(x, y), data, p * 4, a)
    }
    const fit = ramp.finish(6)
    if (!fit || fit.error > 6) return
    ground = {
      type: 'linear',
      x1: stats.cx + lo * ux,
      y1: stats.cy + lo * uy,
      x2: stats.cx + hi * ux,
      y2: stats.cy + hi * uy,
      stops: fit.stops,
    }
    const sampleGround = gradientSampler(ground, 1)
    at = sampleGround
    if (round === 2) break
    const previous = fade
    fade = fadePlane(sample, width, (p, x, y) => {
      const base = sampleGround(x, y)
      let dot = 0
      let weight = 0
      for (let c = 0; c < 3; c++) {
        const delta = 255 - base[c]!
        dot += (data[p * 4 + c]! - base[c]!) * delta
        weight += delta * delta
      }
      const a = dot / weight
      const expected = opacity(previous, x, y)
      if (a > 0.02 && Math.abs(a - expected) < Math.min(a, 0.05)) return [a, weight]
    })
    if (!fade) return
  }

  // The convex outline continues behind foreground shapes. Only the two visible
  // extremes on each row can contribute to its hull.
  const points: { x: number; y: number }[] = []
  let row = -1
  let right = 0
  for (const p of pixels) {
    const x = p % width
    const y = Math.floor(p / width)
    const a = opacity(fade, x + 0.5, y + 0.5)
    if (a < 0.012) continue
    const [r, g, b] = at(x + 0.5, y + 0.5)
    if (darkness(p) >= (765 - r - g - b) * (1 - a / 2)) continue
    if (y !== row) {
      if (row >= 0) points.push({ x: right, y: row + 0.5 })
      points.push({ x, y: y + 0.5 })
      row = y
    }
    right = x + 1
  }
  if (row < 0) return
  points.push({ x: right, y: row + 0.5 })
  const hull = convexHull(points)
  if (hull.length < 3) return
  const [, dx, dy] = fade
  const norm = dx * dx + dy * dy
  const alphas = hull.map(({ x, y }) => opacity(fade, x, y))
  const high = Math.max(...alphas)
  if (high - Math.min(...alphas) < 0.05) return
  const center = (fade[0] + dx * stats.cx + dy * stats.cy) / norm
  const x2 = stats.cx - dx * center
  const y2 = stats.cy - dy * center
  const gradient: LinearGradient = {
    type: 'linear',
    x1: x2 + (high * dx) / norm,
    y1: y2 + (high * dy) / norm,
    x2,
    y2,
    stops: [
      { offset: 0, color: white, opacity: high },
      { offset: 1, color: white, opacity: 0 },
    ],
  }
  return { ground, gradient, outline: fitOutline([...hull, hull[0]!], true, 1) }
}

export function withShine(result: TraceResult, rgba: Rgba, regions: Regions, boxes: Float64Array) {
  const { width, height, shapes } = result
  const base = shapes.find(
    (s) =>
      s.gradient &&
      s.shape?.type === 'rect' &&
      !s.shape.rotation &&
      s.shape.width * s.shape.height > width * height * 0.15,
  )
  const rect = base?.shape
  if (!base || rect?.type !== 'rect') return result
  const sides = [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height]
  const fragments = new Set(
    shapes.slice(shapes.indexOf(base) + 1).filter((s) => {
      if (s.shape || s.region === undefined) return false
      const bounds = boxes.subarray(s.region * 4, s.region * 4 + 4)
      return (
        bounds.every((v, i) => (i < 2 ? v >= sides[i]! - 2 : v <= sides[i]! + 2)) &&
        bounds.some((v, i) => Math.abs(v - sides[i]!) <= 2)
      )
    }),
  )
  if (!fragments.size) return result
  const include = new Uint8Array(regions.color.length)
  for (const s of [base, ...fragments]) include[s.region!] = 1
  const { scale, labels } = regions
  const included = (x: number, y: number) =>
    include[labels[Math.floor((y + 0.5) * scale) * regions.width + Math.floor((x + 0.5) * scale)]!]
  const members = new Uint32Array(width * height)
  let n = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (included(x, y)) members[n++] = y * width + x

  // Seed from the interior. Mixed pixels on foreground edges also lighten the ramp.
  const step = Math.max(1, Math.ceil(Math.sqrt((rect.width * rect.height) / 8192)))
  const inset = Math.ceil(step / 2)
  const sample: number[] = []
  for (let y = step; y < height - inset; y += step)
    for (let x = step; x < width - inset; x += step)
      if (
        included(x, y) &&
        included(x - inset, y) &&
        included(x + inset, y) &&
        included(x, y - inset) &&
        included(x, y + inset)
      )
        sample.push(y * width + x)
  const fitted = fitShine(rgba, members.subarray(0, n), Uint32Array.from(sample))
  if (!fitted) return result
  const shine = {
    color: result.palette.length,
    subpaths: [fitted.outline],
    gradient: fitted.gradient,
  }
  const candidate = {
    ...result,
    palette: [...result.palette, white],
    shapes: shapes.flatMap((s) =>
      s === base ? [{ ...base, gradient: fitted.ground }, shine] : fragments.has(s) ? [] : [s],
    ),
  }
  return mae(rasterize(candidate, width, height), rgba) <=
    mae(rasterize(result, width, height), rgba)
    ? candidate
    : result
}
