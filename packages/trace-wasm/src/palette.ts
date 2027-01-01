// SPDX-License-Identifier: Apache-2.0
// Quantize a picture in OKLab or label its black-and-white ink.
import { oklabPixels, oklabToSrgb, srgbToOklab } from './oklab'
import { adaptiveThreshold } from './prepass'
import { dropUnused } from './regions'
import type { TraceSettings } from './settings'
import { MAX_PALETTE_COLORS, NONE, type LabelMap, type Rgb, type Rgba } from './types'

type Oklab = ReturnType<typeof srgbToOklab>

interface Fit {
  centers: Oklab[]
  counts: Uint32Array
  error: number
  /** the sample points over ΔE FAR from their centre */
  far: number
}

/** a flat colour this far (ΔE) from every palette colour is missing from the palette */
const FAR = 0.06

const AUTOMATIC_COUNTS = [2, 3, 4, 6, 8, 12, 16, 20, 24]
const SAMPLE_LIMIT = 10_000
/** at most this many thin-line middles join a flat picture's sample */
const LINE_SAMPLE = 3_000

function squaredDistance(l: number, a: number, b: number, center: Oklab): number {
  const dl = l - center[0]
  const da = a - center[1]
  const db = b - center[2]
  return dl * dl + da * da + db * db
}

function nearest(l: number, a: number, b: number, centers: Oklab[]): number {
  let best = 0
  let distance = Infinity
  for (let i = 0; i < centers.length; i++) {
    const error = squaredDistance(l, a, b, centers[i]!)
    if (error < distance) {
      best = i
      distance = error
    }
  }
  return best
}

/** the one of `colors` the tracer would give a pixel of `color` */
export const nearestColor = (color: Rgb, colors: Rgb[]): Rgb =>
  colors[
    nearest(
      ...srgbToOklab(...color),
      colors.map((c) => srgbToOklab(...c)),
    )
  ]!

function point(lab: Float32Array, i: number): Oklab {
  return [lab[i]!, lab[i + 1]!, lab[i + 2]!]
}

function colourKey(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b
}

function sampleOpaque(
  data: Uint8ClampedArray,
  opaque: number,
  knownColors: Rgb[],
  random: () => number,
  blends: Uint8Array,
): Float32Array {
  const size = Math.min(opaque, SAMPLE_LIMIT)
  const extras = opaque > size ? knownColors : []
  const sample = new Float32Array((size + extras.length) * 3)
  let seen = 0
  let picked = 0
  let end = Math.floor(opaque / size)
  let next = Math.floor(random() * end)
  for (let i = 0; picked < size && i < data.length; i += 4) {
    if (data[i + 3]! < 128 || blends[i >> 2] || seen++ !== next) continue
    sample.set(srgbToOklab(data[i]!, data[i + 1]!, data[i + 2]!), picked++ * 3)
    const start = end
    end = Math.floor(((picked + 1) * opaque) / size)
    next = start + Math.floor(random() * (end - start))
  }
  // A fixed palette can use colours that are too rare for the regular sample.
  for (let i = 0; i < extras.length; i++) sample.set(srgbToOklab(...extras[i]!), (size + i) * 3)
  return sample
}

/**
 * Anti-aliased edge pixels: a pixel whose colour lies between its two opposite neighbours
 * (left and right, or above and below) that differ a lot. They blend two flat colours, so
 * they stay out of the clustering (or they would make clusters of their own) and take the
 * label of the nearer of its two neighbours after (`snapBlends`). The value is the step to
 * those neighbours: 1 across, the width down.
 */
function blendPixels({ width, height, data }: Rgba): Uint8Array {
  const blends = new Uint8Array(width * height)
  const between = (p: number, a: number, b: number) => {
    let ab2 = 0
    let dot = 0
    for (let c = 0; c < 3; c++) {
      const ab = data[b * 4 + c]! - data[a * 4 + c]!
      ab2 += ab * ab
      dot += (data[p * 4 + c]! - data[a * 4 + c]!) * ab
    }
    if (ab2 < 48 * 48) return false
    const t = dot / ab2
    if (t <= 0.1 || t >= 0.9) return false
    let off = 0
    for (let c = 0; c < 3; c++) {
      const d = data[a * 4 + c]! + t * (data[b * 4 + c]! - data[a * 4 + c]!) - data[p * 4 + c]!
      off += d * d
    }
    return off < 12 * 12
  }
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x
      if (between(p, p - 1, p + 1)) blends[p] = 1
      else if (between(p, p - width, p + width)) blends[p] = width
    }
  return blends
}

/**
 * An edge pixel takes the label of the neighbour it is closer to in colour, so an
 * anti-aliased edge leaves no thin ring of an in-between palette colour.
 */
function snapBlends(map: LabelMap, { data }: Rgba, blends: Uint8Array): LabelMap {
  const labels = map.labels.slice()
  const distance = (p: number, q: number) =>
    Math.abs(data[p * 4]! - data[q * 4]!) +
    Math.abs(data[p * 4 + 1]! - data[q * 4 + 1]!) +
    Math.abs(data[p * 4 + 2]! - data[q * 4 + 2]!)
  // twice: a two-pixel edge settles from its sides inwards
  for (let pass = 0; pass < 2; pass++)
    for (let p = 0; p < labels.length; p++) {
      const step = blends[p]!
      if (!step || labels[p] === NONE) continue
      const near = distance(p, p - step) <= distance(p, p + step) ? p - step : p + step
      if (labels[near] !== NONE) labels[p] = labels[near]!
    }
  return { ...map, labels }
}

function seedCenters(
  points: Float32Array,
  centers: Oklab[],
  count: number,
  random: () => number,
): void {
  const size = points.length / 3
  if (centers.length === 0) centers.push(point(points, 3 * Math.floor(random() * size)))
  if (centers.length >= count) return
  const distances = new Float64Array(size).fill(Infinity)
  for (let c = 0; c < centers.length; c++) {
    const center = centers[c]!
    let total = 0
    for (let i = 0; i < size; i++) {
      const p = i * 3
      const error = squaredDistance(points[p]!, points[p + 1]!, points[p + 2]!, center)
      const closest = Math.min(distances[i]!, error)
      distances[i] = closest
      total += closest
    }
    if (c + 1 < centers.length) continue
    if (centers.length === count || total === 0) break
    let pick = random() * total
    for (let i = 0; i < size; i++) {
      pick -= distances[i]!
      if (pick < 0) {
        centers.push(point(points, i * 3))
        break
      }
    }
  }
}

function fit(points: Float32Array, previous: Oklab[], count: number, random: () => number): Fit {
  const centers = previous.slice()
  seedCenters(points, centers, count, random)
  const counts = new Uint32Array(centers.length)
  const sums = new Float64Array(centers.length * 3)
  let error = 0
  let far = 0
  for (let iteration = 0; iteration <= 5; iteration++) {
    counts.fill(0)
    sums.fill(0)
    error = 0
    far = 0
    for (let p = 0; p < points.length; p += 3) {
      const l = points[p]!
      const a = points[p + 1]!
      const b = points[p + 2]!
      const label = nearest(l, a, b, centers)
      const q = label * 3
      const e = squaredDistance(l, a, b, centers[label]!)
      error += e
      if (e > FAR * FAR) far++
      counts[label] = counts[label]! + 1
      sums[q] = sums[q]! + l
      sums[q + 1] = sums[q + 1]! + a
      sums[q + 2] = sums[q + 2]! + b
    }
    if (iteration === 5) break
    let moved = false
    for (let c = 0; c < centers.length; c++) {
      const n = counts[c]!
      if (n === 0) continue
      const q = c * 3
      const l = sums[q]! / n
      const a = sums[q + 1]! / n
      const b = sums[q + 2]! / n
      moved ||= squaredDistance(l, a, b, centers[c]!) > 1e-10
      centers[c] = [l, a, b]
    }
    if (!moved) break
  }
  return { centers, counts, error: error / (points.length / 3), far }
}

function mergeNearby({ centers, counts }: Fit): Oklab[] {
  const merged = centers.filter((_, i) => counts[i]! > 0)
  const weights = Array.from(counts).filter((count) => count > 0)
  while (merged.length > 1) {
    let closest = 0.03 ** 2
    let first = -1
    let second = -1
    for (let i = 0; i < merged.length; i++) {
      for (let j = i + 1; j < merged.length; j++) {
        const distance = squaredDistance(...merged[i]!, merged[j]!)
        if (distance < closest) {
          closest = distance
          first = i
          second = j
        }
      }
    }
    if (first === -1) break
    const a = merged[first]!
    const b = merged[second]!
    const n = weights[first]!
    const m = weights[second]!
    const total = n + m
    merged[first] = [
      (a[0] * n + b[0] * m) / total,
      (a[1] * n + b[1] * m) / total,
      (a[2] * n + b[2] * m) / total,
    ]
    weights[first] = total
    merged.splice(second, 1)
    weights.splice(second, 1)
  }
  return merged
}

function assign({ width, height, data }: Rgba, palette: Rgb[]): LabelMap {
  const centers = palette.map((color) => srgbToOklab(...color))
  const labels = new Uint8Array(width * height).fill(NONE)
  if (palette.length > 0) {
    // Many pixels repeat the same RGB bytes. Cache their exact nearest centre.
    const keys = new Uint32Array(1 << 16)
    const cached = new Uint8Array(keys.length)
    for (let i = 0; i < labels.length; i++) {
      const p = 4 * i
      if (data[p + 3]! < 128) continue
      const r = data[p]!
      const g = data[p + 1]!
      const b = data[p + 2]!
      const key = colourKey(r, g, b) + 1
      const slot = Math.imul(key, 0x9e3779b1) >>> 16
      if (keys[slot] !== key) {
        cached[slot] = nearest(...srgbToOklab(r, g, b), centers)
        keys[slot] = key
      }
      labels[i] = cached[slot]!
    }
  }
  return dropUnused({ width, height, labels, palette, scale: 1 })
}

function restoreFixedCount(rgba: Rgba, map: LabelMap, knownColors: Rgb[]): LabelMap {
  const lab = oklabPixels(rgba)
  const centers = map.palette.map((color) => srgbToOklab(...color))
  const distances = new Float64Array(centers.length).fill(Infinity)
  const representatives = new Uint32Array(centers.length)
  for (let p = 0; p < map.labels.length; p++) {
    const label = map.labels[p]!
    if (label === NONE) continue
    const q = p * 3
    const distance = squaredDistance(lab[q]!, lab[q + 1]!, lab[q + 2]!, centers[label]!)
    if (distance < distances[label]!) {
      distances[label] = distance
      representatives[label] = p * 4
    }
  }
  // Exact source colours keep every cluster occupied even after centres round to RGB bytes.
  const palette: Rgb[] = Array.from(representatives, (p) => [
    rgba.data[p]!,
    rgba.data[p + 1]!,
    rgba.data[p + 2]!,
  ])
  const keys = new Set(palette.map((color) => colourKey(...color)))
  for (const color of knownColors) {
    if (palette.length === knownColors.length) break
    const key = colourKey(...color)
    if (keys.has(key)) continue
    keys.add(key)
    palette.push(color)
  }
  return assign(rgba, palette)
}

/**
 * Flat pixels (1): like (within ΔRGB 30) at least five of their eight neighbours, or (2)
 * the middle of a thin line (its ink). An edge's blended pixels are neither, so they make no
 * palette colours of their own and take one of their two sides (`snapMixed`).
 */
function flatPixels({ width, height, data }: Rgba): Uint8Array {
  const flat = new Uint8Array(width * height)
  const distance = (p: number, q: number) =>
    Math.abs(data[p * 4]! - data[q * 4]!) +
    Math.abs(data[p * 4 + 1]! - data[q * 4 + 1]!) +
    Math.abs(data[p * 4 + 2]! - data[q * 4 + 2]!) +
    Math.abs(data[p * 4 + 3]! - data[q * 4 + 3]!)
  const like = (p: number, q: number) => distance(p, q) < 30
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x
      let n = 0
      for (const q of [
        p - width - 1,
        p - width,
        p - width + 1,
        p - 1,
        p + 1,
        p + width - 1,
        p + width,
        p + width + 1,
      ])
        if (like(p, q)) n++
      if (n >= 5) flat[p] = 1
      else if (
        lineCore(p, 1) ||
        lineCore(p, width) ||
        lineCore(p, width + 1) ||
        lineCore(p, width - 1)
      )
        flat[p] = 2
    }
  return flat

  /**
   * The middle of a line one or two pixels wide that runs across `step`: alike along the
   * line, and the two sides beyond it alike each other and unlike it
   */
  function lineCore(p: number, step: number): boolean {
    const along =
      step === 1 ? width : step === width ? 1 : step === width + 1 ? width - 1 : width + 1
    if (!like(p, p - along) || !like(p, p + along)) return false
    let before = p - step
    let after = p + step
    if (like(p, after)) after += step
    else if (like(p, before)) before -= step
    if (before < 0 || after >= width * height) return false
    // (the sides may differ, anti-aliased; but each less than either differs from the line)
    const side = distance(before, after)
    return (
      !like(p, before) && !like(p, after) && side < distance(p, before) && side < distance(p, after)
    )
  }
}

/**
 * A pixel that is not flat is a blend of a flat colour within two pixels (its ground) and
 * the ink of the same neighbourhood: the colour of the pixel there that differs most from
 * that ground (a thin stroke's middle, or the far side of an edge). It takes the ground
 * whose line to its ink passes closest to it, and of the two the one it is nearer to along
 * that line. So a thin stroke keeps its own ink and an edge takes one of its two sides,
 * never a third colour that happens to be nearer.
 */
/** how far (squared ΔRGB) a blend may miss the line between its two colours */
const INK_FIT = 3 * 12 * 12

/** the squared distance from a colour to the segment between two others */
function offLine(r: number, g: number, b: number, [ar, ag, ab]: Rgb, [cr, cg, cb]: Rgb): number {
  const vr = cr - ar
  const vg = cg - ag
  const vb = cb - ab
  const len2 = vr * vr + vg * vg + vb * vb
  const t =
    len2 === 0
      ? 0
      : Math.min(1, Math.max(0, ((r - ar) * vr + (g - ag) * vg + (b - ab) * vb) / len2))
  return (ar + t * vr - r) ** 2 + (ag + t * vg - g) ** 2 + (ab + t * vb - b) ** 2
}

/** a pixel this opaque or more is a blend of colours alone (snapMixed) */
const OPAQUE = 250

/** the share of a thin stroke's ink a pixel needs to be ink (snapMixed) */
const THIN_INK = 0.35

function snapMixed(map: LabelMap, { data }: Rgba, flat: Uint8Array): LabelMap {
  const { width, height, palette } = map
  const labels = map.labels.slice()
  const grounds: number[] = []
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      // a see-through pixel (a rim on transparency) is no blend of two colours: it keeps its own
      if (flat[p] === 1 || map.labels[p] === NONE || data[p * 4 + 3]! < OPAQUE) continue
      const top = Math.max(0, y - 2)
      const bottom = Math.min(height - 1, y + 2)
      const left = Math.max(0, x - 2)
      const right = Math.min(width - 1, x + 2)
      grounds.length = 0
      for (let qy = top; qy <= bottom; qy++)
        for (let qx = left; qx <= right; qx++) {
          const q = qy * width + qx
          if (flat[q] === 1 && map.labels[q] !== NONE && !grounds.includes(map.labels[q]!))
            grounds.push(map.labels[q]!)
        }
      if (grounds.length === 0) continue
      const r = data[p * 4]!
      const g = data[p * 4 + 1]!
      const b = data[p * 4 + 2]!
      let bestOff = Infinity
      for (const a of grounds) {
        const [ar, ag, ab] = palette[a]!
        // the ink: the neighbourhood's pixel farthest from this ground, as its palette colour
        let ink = a
        let inkPixel = p
        let farthest = -1
        for (let qy = top; qy <= bottom; qy++)
          for (let qx = left; qx <= right; qx++) {
            const q = qy * width + qx
            if (map.labels[q] === NONE || data[q * 4 + 3]! < OPAQUE) continue
            const d =
              (data[q * 4]! - ar) ** 2 + (data[q * 4 + 1]! - ag) ** 2 + (data[q * 4 + 2]! - ab) ** 2
            if (d > farthest) {
              farthest = d
              ink = map.labels[q]!
              inkPixel = q
            }
          }
        // its palette colour, unless that is no blend partner of the ground (a faint dot
        // whose nearest colour is some other ink): then the colour whose line from the ground
        // passes closest to it, the shorter line on a tie
        const fr = data[inkPixel * 4]!
        const fg = data[inkPixel * 4 + 1]!
        const fb = data[inkPixel * 4 + 2]!
        if (offLine(fr, fg, fb, palette[a]!, palette[ink]!) > INK_FIT) {
          let fit = Infinity
          for (let c = 0; c < palette.length; c++) {
            if (c === a) continue
            const [cr, cg, cb] = palette[c]!
            const o =
              offLine(fr, fg, fb, palette[a]!, palette[c]!) +
              ((cr - ar) ** 2 + (cg - ag) ** 2 + (cb - ab) ** 2) * 1e-4
            if (o < fit) {
              fit = o
              ink = c
            }
          }
        }
        const [cr, cg, cb] = palette[ink]!
        const vr = cr - ar
        const vg = cg - ag
        const vb = cb - ab
        const len2 = vr * vr + vg * vg + vb * vb
        const t =
          len2 === 0
            ? 0
            : Math.min(1, Math.max(0, ((r - ar) * vr + (g - ag) * vg + (b - ab) * vb) / len2))
        const off = (ar + t * vr - r) ** 2 + (ag + t * vg - g) ** 2 + (ab + t * vb - b) ** 2
        if (off < bestOff) {
          bestOff = off
          // a thin stroke (its ink no flat area) keeps its fainter pixels too, or it breaks
          labels[p] = t < (flat[inkPixel] === 1 ? 0.5 : THIN_INK) ? a : ink
        }
      }
    }
  return { ...map, labels }
}

export function quantize(
  rgba: Rgba,
  /** snapEdges: anti-aliased edge pixels take a neighbour's label (graphics, not photos) */
  /** flatColours: a graphic of flat colours, clustered from its flat pixels only, every
   * other pixel a blend of two of them (snapMixed) */
  opts: Pick<TraceSettings, 'colors' | 'detail' | 'palette'> & {
    snapEdges?: boolean
    flatColours?: boolean
  },
): LabelMap {
  if (opts.palette?.strict) return assign(rgba, opts.palette.colors.slice(0, MAX_PALETTE_COLORS))

  const { data } = rgba
  const knownColors: Rgb[] = []
  const keys = new Set<number>()
  const blends = blendPixels(rgba)
  const flat = opts.flatColours ? flatPixels(rgba) : null
  let flatCount = 0
  if (flat) for (let p = 0; p < flat.length; p++) flatCount += flat[p]!
  // graphics cluster their flat pixels only (unless too few: a picture of thin lines)
  const skip =
    flat && flatCount > flat.length * 0.02 ? flat.map((f, p) => (f ? 0 : 1) | blends[p]!) : blends
  let opaque = 0
  let sampled = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    opaque++
    if (!skip[i >> 2]) sampled++
    if (knownColors.length < opts.colors) {
      const color: Rgb = [data[i]!, data[i + 1]!, data[i + 2]!]
      const key = colourKey(...color)
      if (!keys.has(key)) {
        keys.add(key)
        knownColors.push(color)
      }
    }
  }
  if (opaque === 0) return assign(rgba, [])

  let seed = 0x4e2b91d3
  const random = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 0x100000000
  }
  // a picture of nothing but edges still has its own colours to sample
  if (sampled === 0) skip.fill(0)
  const sample = sampleOpaque(data, sampled || opaque, knownColors, random, skip)
  // thin lines are few pixels but whole inks: every line middle (up to a cap) joins the sample
  let points = sample
  if (flat && skip !== blends) {
    const cores: number[] = []
    for (let p = 0; p < flat.length; p++)
      if (flat[p] === 2 && data[p * 4 + 3]! >= 128) cores.push(p)
    const step = Math.max(1, Math.ceil(cores.length / LINE_SAMPLE))
    const extra = new Float32Array(Math.ceil(cores.length / step) * 3)
    for (let i = 0, j = 0; i < cores.length; i += step, j++) {
      const q = cores[i]! * 4
      extra.set(srgbToOklab(data[q]!, data[q + 1]!, data[q + 2]!), j * 3)
    }
    points = new Float32Array(sample.length + extra.length)
    points.set(sample)
    points.set(extra, sample.length)
  }
  let centers: Oklab[]
  if (opts.colors > 0) {
    // Fixed counts keep even close but distinguishable colours.
    const fixed = fit(points, [], knownColors.length, random)
    centers = fixed.centers.filter((_, i) => fixed.counts[i]! > 0)
  } else {
    // Grow K until the RMS error (ΔE) is down to the detail's target, or stops dropping. The
    // anti-aliased edges of a flat logo leave about ΔE 1; a cartoon needs ~16, a photo 24.
    const target = (2.6 - opts.detail * 0.02) / 100
    const relativeDrop = 0.05
    let best = fit(points, [], AUTOMATIC_COUNTS[0]!, random)
    // a graphic's flat pixels have exact colours: grow K while some of them, however few
    // (a thin stroke's ink), are far from every colour so far
    const flatSample = skip !== blends
    const missing = (f: Fit) => f.far > Math.max(3, (points.length / 3) * 0.0008)
    for (let i = 1; i < AUTOMATIC_COUNTS.length; i++) {
      if (best.error <= target ** 2 && !(flatSample && missing(best))) break
      const grown = fit(points, best.centers, AUTOMATIC_COUNTS[i]!, random)
      if (grown.error > best.error * (1 - relativeDrop) && !(flatSample && missing(best))) break
      best = grown
    }
    centers = mergeNearby(best)
  }

  let palette = centers.map((center) => oklabToSrgb(...center))
  const custom = opts.palette?.colors ?? []
  if (custom.length > 0) {
    const customLab = custom.map((color) => srgbToOklab(...color))
    palette = centers.map((center, i) => {
      const match = nearest(...center, customLab)
      return squaredDistance(...center, customLab[match]!) <= 0.12 ** 2
        ? custom[match]!
        : palette[i]!
    })
  }
  let assigned = assign(rgba, palette)
  if (flat && skip !== blends && opts.colors === 0 && custom.length === 0) {
    // a colour of few flat pixels is a blend the clustering caught (a thin line's partial
    // pixels), not an ink: it goes, and those pixels take a blend of the others
    const support = new Uint32Array(assigned.palette.length)
    for (let p = 0; p < flat.length; p++)
      if (flat[p] && assigned.labels[p] !== NONE) support[assigned.labels[p]!]!++
    const least = Math.max(30, flat.length * 0.00015)
    const kept = assigned.palette.filter((_, i) => support[i]! >= least)
    if (kept.length >= 2 && kept.length < assigned.palette.length) assigned = assign(rgba, kept)
  }
  const map =
    flat && skip !== blends
      ? dropUnused(snapMixed(assigned, rgba, flat))
      : opts.snapEdges
        ? dropUnused(snapBlends(assigned, rgba, blends))
        : assigned
  if (custom.length === 0 && map.palette.length < knownColors.length) {
    return restoreFixedCount(rgba, map, knownColors)
  }
  return map
}

export function binarize(rgba: Rgba, lineart: boolean): LabelMap {
  const { width, height, data } = rgba
  const labels = new Uint8Array(width * height).fill(NONE)
  if (lineart) {
    const mask = adaptiveThreshold(rgba, 0, 15)
    for (let p = 0; p < labels.length; p++) {
      if (mask[p] === 1) labels[p] = 0
    }
  } else {
    const greys = new Uint8Array(labels.length)
    const histogram = new Uint32Array(256)
    let count = 0
    let sum = 0
    for (let p = 0; p < labels.length; p++) {
      const i = p * 4
      if (data[i + 3]! < 128) continue
      const grey = Math.round((299 * data[i]! + 587 * data[i + 1]! + 114 * data[i + 2]!) / 1000)
      greys[p] = grey
      histogram[grey] = histogram[grey]! + 1
      count++
      sum += grey
    }

    let darkCount = 0
    let darkSum = 0
    let best = 0
    let threshold = 127
    for (let grey = 0; grey < 255; grey++) {
      const n = histogram[grey]!
      if (n === 0) continue
      darkCount += n
      darkSum += n * grey
      const lightCount = count - darkCount
      if (lightCount === 0) break
      const difference = darkSum / darkCount - (sum - darkSum) / lightCount
      const variance = darkCount * lightCount * difference * difference
      if (variance > best) {
        best = variance
        threshold = grey
      }
    }
    for (let p = 0; p < labels.length; p++) {
      if (data[p * 4 + 3]! >= 128 && greys[p]! <= threshold) labels[p] = 0
    }
  }
  return { width, height, labels, palette: [[0, 0, 0]], scale: 1 }
}
