// SPDX-License-Identifier: Apache-2.0
// The Image menu's adjustments as pixel maps (docs/spec/image-editor.md, Adjustments):
// each reads `src` and writes `dst` of the same size, alpha unchanged. Brightness/Contrast
// and Curves are a lookup table a channel, so a large picture follows the slider.
import type { Pixels } from '../pixels'

/** reads `src`, writes the adjusted pixels to `dst`; a slow one may tell `progress` the share done (0–1) */
export type Render = (src: Pixels, dst: Pixels, progress?: (share: number) => void) => void
export type Point = [number, number]

export const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

/** pixels of 8 bits, or as unrounded numbers 0–255: rows of a file of 16 bits a channel */
export type Samples = Omit<Pixels, 'data'> & { data: Uint8ClampedArray | Float64Array }

const unrounded = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)
/** how a result goes into `dst`: rounded at 8 bits only */
export const fitTo = (dst: Samples) => (dst.data instanceof Float64Array ? unrounded : clamp)

/**
 * what an adjustment makes of a channel's value, both 0–255 and neither rounded nor clamped: the
 * 8-bit table and the 16-bit one (formats/deep.ts) come from the same sum
 */
export type Tone = (v: number) => number

/** the 256-entry table of a tone */
export const tableOf = (tone: Tone): Uint8Array =>
  Uint8Array.from({ length: 256 }, (_, v) => clamp(tone(v)))

/** the grey of a colour by luma (Rec. 601), 0–255 unrounded */
export const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b

/** '#rrggbb' as [r, g, b] */
export const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** [r, g, b] (0–255) as '#rrggbb' */
export const rgbHex = (rgb: readonly number[]) =>
  '#' + rgb.map((v) => clamp(v).toString(16).padStart(2, '0')).join('')

/** one channel's levels: input black and white points (0–255), gamma (0.1–9.99), output range */
export type Level = { black: number; gamma: number; white: number; low: number; high: number }

export const neutralLevel = (): Level => ({ black: 0, gamma: 1, white: 255, low: 0, high: 255 })

/** one channel's levels */
export function levelTone({ black, gamma, white, low, high }: Level): Tone {
  const span = Math.max(1, white - black)
  return (v) => low + (high - low) * Math.min(1, Math.max(0, (v - black) / span)) ** (1 / gamma)
}

export const levelTable = (level: Level): Uint8Array => tableOf(levelTone(level))

/** the channels' tables of Levels: each colour channel's, then the RGB channel's over them */
export function levelTables(channels: readonly Level[]): [Uint8Array, Uint8Array, Uint8Array] {
  const [all, ...each] = channels.map(levelTable)
  const [r, g, b] = each.map((table) => table.map((v) => all![v]!))
  return [r!, g!, b!]
}

/** Temperature and Tint (each −100 to 100) as what red, green and blue are multiplied by: up to 30 % more or less */
export const temperatureTintGains = (temperature: number, tint: number) =>
  [temperature, -tint, -temperature].map((v) => 1 + (0.3 * v) / 100)

/** Temperature and Tint as red, green and blue tables */
export const temperatureTintTables = (temperature: number, tint: number) =>
  temperatureTintGains(temperature, tint).map((k) => tableOf((v) => v * k)) as [
    Uint8Array,
    Uint8Array,
    Uint8Array,
  ]

/** brightness and contrast, each −100 to 100, the same for every channel */
export function brightnessContrast(brightness: number, contrast: number): Tone {
  const c = Math.min(contrast, 99.6) * 2.55
  const f = (259 * (c + 255)) / (255 * (259 - c))
  const b = brightness * 1.5
  return (v) => (v + b - 128) * f + 128
}

/**
 * The tone of a curve through `points` (x 0–255, sorted or not): a monotone
 * cubic (Fritsch–Carlson), so it never overshoots between points; level past the ends.
 */
export function curveTone(points: readonly Point[]): Tone {
  const p = [...points].sort((a, b) => a[0] - b[0])
  const n = p.length
  const d = p.slice(1).map((q, i) => (q[1] - p[i]![1]) / (q[0] - p[i]![0] || 1))
  const m = p.map((_, i) =>
    i === 0
      ? (d[0] ?? 0)
      : i === n - 1
        ? d[n - 2]!
        : d[i - 1]! * d[i]! <= 0
          ? 0
          : (d[i - 1]! + d[i]!) / 2,
  )
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0
      continue
    }
    const a = m[i]! / d[i]!
    const b = m[i + 1]! / d[i]!
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]!
      m[i + 1] = t * b * d[i]!
    }
  }
  return (x) => {
    if (x <= p[0]![0]) return p[0]![1]
    if (x >= p[n - 1]![0]) return p[n - 1]![1]
    let k = 0
    while (p[k + 1]![0] < x) k++
    const [x0, y0] = p[k]!
    const [x1, y1] = p[k + 1]!
    const h = x1 - x0
    const t = (x - x0) / h
    const t2 = t * t
    const t3 = t2 * t
    return (
      (2 * t3 - 3 * t2 + 1) * y0 +
      (t3 - 2 * t2 + t) * h * m[k]! +
      (-2 * t3 + 3 * t2) * y1 +
      (t3 - t2) * h * m[k + 1]!
    )
  }
}

export const curveTable = (points: readonly Point[]): Uint8Array => tableOf(curveTone(points))

/** each channel through its own table */
export function mapTables(
  src: Pixels,
  dst: Pixels,
  r: Uint8Array,
  g: Uint8Array,
  b: Uint8Array,
): void {
  const s = src.data
  const o = dst.data
  for (let i = 0; i < s.length; i += 4) {
    o[i] = r[s[i]!]!
    o[i + 1] = g[s[i + 1]!]!
    o[i + 2] = b[s[i + 2]!]!
    o[i + 3] = s[i + 3]!
  }
}

/** a render through one table a channel */
export const tables =
  (r: Uint8Array, g = r, b = r): Render =>
  (src, dst) =>
    mapTables(src, dst, r, g, b)

const hslPart = (n: number, h: number, l: number, a: number) => {
  const k = (n + 2 * h) % 12
  return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
}

/** hue −180° to 180°, saturation and lightness −100 to 100 (HSL, as the familiar dialog has it) */
export function hueSaturation(
  src: Samples,
  dst: Samples,
  hue: number,
  saturation: number,
  lightness: number,
): void {
  hslShift(src, dst, (_, out) => {
    out.hue = hue
    out.saturation = saturation
    out.lightness = lightness
  })
}

/** the shift a pixel gets: hue −180° to 180°, saturation and lightness −100 to 100 */
interface HslShift {
  hue: number
  saturation: number
  lightness: number
}

/**
 * The Hue/Saturation change, each pixel by the shift `shiftOf` sets from its hue (degrees,
 * 0–360; NaN for a grey) and its chroma (0–1)
 */
export function hslShift(
  src: Samples,
  dst: Samples,
  shiftOf: (hue: number, out: HslShift, chroma: number) => void,
): void {
  const fit = fitTo(dst)
  const s = src.data
  const o = dst.data
  const at: HslShift = { hue: 0, saturation: 0, lightness: 0 }
  for (let i = 0; i < s.length; i += 4) {
    const r = s[i]! / 255
    const g = s[i + 1]! / 255
    const b = s[i + 2]! / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const c0 = max - min
    let h = 0
    if (c0 > 0)
      h = max === r ? ((g - b) / c0 + 6) % 6 : max === g ? (b - r) / c0 + 2 : (r - g) / c0 + 4
    shiftOf(c0 > 0 ? h * 60 : NaN, at, c0)
    // Master and a colour's shift add up, at most to the end of the scale
    const sat = Math.max(0, 1 + at.saturation / 100)
    const light = Math.max(-1, Math.min(1, at.lightness / 100))
    h = (h + (((at.hue % 360) + 360) % 360) / 60) % 6
    // the chroma scaled by the saturation, within what the lightness allows
    const c = Math.min(c0 * sat, 1 - Math.abs(2 * l - 1))
    // HSL back to RGB: f(n) = l − c/2 · clamp(min(k − 3, 9 − k), −1, 1), k = (n + 2h) mod 12
    let rr = hslPart(0, h, l, c / 2)
    let gg = hslPart(8, h, l, c / 2)
    let bb = hslPart(4, h, l, c / 2)
    if (light > 0) {
      rr += (1 - rr) * light
      gg += (1 - gg) * light
      bb += (1 - bb) * light
    } else if (light < 0) {
      rr *= 1 + light
      gg *= 1 + light
      bb *= 1 + light
    }
    o[i] = fit(rr * 255)
    o[i + 1] = fit(gg * 255)
    o[i + 2] = fit(bb * 255)
    o[i + 3] = s[i + 3]!
  }
}

/** grey by luma (Rec. 601), alpha kept */
export function desaturate(src: Samples, dst: Samples): void {
  const fit = fitTo(dst)
  const s = src.data
  const o = dst.data
  for (let i = 0; i < s.length; i += 4) {
    const y = fit(luma(s[i]!, s[i + 1]!, s[i + 2]!))
    o[i] = o[i + 1] = o[i + 2] = y
    o[i + 3] = s[i + 3]!
  }
}

/**
 * keeps `dst` to the selection: each pixel moves from `src` toward `dst` by the mask's weight,
 * its colour weighted by alpha, or one moved over transparency would darken
 */
export function masked(src: Pixels, dst: Pixels, mask: Uint8Array): void {
  const s = src.data
  const o = dst.data
  for (let p = 0; p < mask.length; p++) {
    const w = mask[p]!
    if (w === 255) continue
    const i = p * 4
    const from = s[i + 3]! * (255 - w)
    const to = o[i + 3]! * w
    const a = from + to
    // transparent before and after: the hidden colour stays, as an undo saves only the selection's tiles
    for (let c = i; c < i + 3; c++) o[c] = a ? (s[c]! * from + o[c]! * to) / a : s[c]!
    o[i + 3] = a / 255
  }
}

/** the box [x0, y0, x1, y1) round the mask's selected pixels, or null when none is */
export function bounds(
  mask: Uint8Array,
  width: number,
  height: number,
): [number, number, number, number] | null {
  let x0 = width
  let y0 = height
  let x1 = 0
  let y1 = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x]) {
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        y1 = y + 1
      }
  return x0 < x1 ? [x0, y0, x1, y1] : null
}

/** the count of each value of each channel (red, green, blue) over the opaque pixels */
export function histogram(p: Pixels): [Uint32Array, Uint32Array, Uint32Array] {
  const h: [Uint32Array, Uint32Array, Uint32Array] = [
    new Uint32Array(256),
    new Uint32Array(256),
    new Uint32Array(256),
  ]
  const d = p.data
  for (let i = 0; i < d.length; i += 4)
    if (d[i + 3]) {
      h[0][d[i]!]!++
      h[1][d[i + 1]!]!++
      h[2][d[i + 2]!]!++
    }
  return h
}
