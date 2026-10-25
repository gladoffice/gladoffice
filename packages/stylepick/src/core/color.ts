// SPDX-License-Identifier: Apache-2.0
/**
 * Colour maths for the design module (design SPEC section 6). Everything is computed in
 * OKLCH and converted to sRGB at the end; out-of-gamut colours lose chroma only.
 * Output values are rounded (8-bit hex, 3-decimal OKLCH) so results are stable across engines.
 */

export type Oklch = [l: number, c: number, h: number]
type Rgb = [number, number, number]

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`not a #RRGGBB colour: ${hex}`)
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as Rgb
}

export function rgbToHex(rgb: Rgb): string {
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(Math.min(1, Math.max(0, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .toUpperCase()
  )
}

function linearToOklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function oklabToLinear([L, a, b]: Rgb): Rgb {
  const l = L + 0.3963377774 * a + 0.2158037573 * b
  const m = L - 0.1055613458 * a - 0.0638541728 * b
  const s = L - 0.0894841775 * a - 1.291485548 * b
  const l3 = l * l * l
  const m3 = m * m * m
  const s3 = s * s * s
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ]
}

export function hexToOklab(hex: string): Rgb {
  return linearToOklab(hexToRgb(hex).map(toLinear) as Rgb)
}

export function hexToOklch(hex: string): Oklch {
  const [l, a, b] = hexToOklab(hex)
  const c = Math.hypot(a, b)
  let h = (Math.atan2(b, a) * 180) / Math.PI
  if (h < 0) h += 360
  return [l, c, c < 1e-4 ? 0 : h]
}

function oklchToLinear([l, c, h]: Oklch): Rgb {
  const r = (h * Math.PI) / 180
  return oklabToLinear([l, c * Math.cos(r), c * Math.sin(r)])
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6)

/** Reduce chroma (never lightness or hue) until the colour fits sRGB. */
export function clampChroma([l, c, h]: Oklch): Oklch {
  const L = Math.min(1, Math.max(0, l))
  if (inGamut(oklchToLinear([L, c, h]))) return [L, c, h]
  let lo = 0
  let hi = c
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (inGamut(oklchToLinear([L, mid, h]))) lo = mid
    else hi = mid
  }
  return [L, lo, h]
}

/** The largest chroma sRGB can show at this lightness and hue (used by the neon tone). */
export function maxChroma(l: number, h: number): number {
  return clampChroma([l, 0.4, h])[1]
}

export function oklchToHex(lch: Oklch): string {
  return rgbToHex(
    oklchToLinear(clampChroma(lch)).map((v) => toGamma(Math.min(1, Math.max(0, v)))) as Rgb,
  )
}

/** Rounded OKLCH of a hex colour, for printing. */
export function describeOklch(hex: string): [number, number, number] {
  const [l, c, h] = hexToOklch(hex)
  return [Math.round(l * 1000) / 1000, Math.round(c * 1000) / 1000, Math.round(h)]
}

// --- WCAG 2 contrast -----------------------------------------------------------------

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export const CONTRAST = { body: 4.5, large: 3 } as const

/**
 * Move the foreground's lightness away from the background until the pair reaches `ratio`
 * (design SPEC 6.9). Hue and chroma are kept where the gamut allows.
 */
export function ensureContrast(fg: string, bg: string, ratio: number): string {
  if (contrast(fg, bg) >= ratio) return fg
  const [l, c, h] = hexToOklch(fg)
  const darker = luminance(bg) > 0.18
  for (let step = 1; step <= 100; step++) {
    const L = darker ? l - step * 0.01 : l + step * 0.01
    if (L < 0 || L > 1) break
    const hex = oklchToHex([L, c, h])
    if (contrast(hex, bg) >= ratio) return hex
  }
  return darker ? '#000000' : '#FFFFFF'
}

export function oklabDistance(a: string, b: string): number {
  const [x, y] = [hexToOklab(a), hexToOklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

// --- colour-vision deficiency simulation (Machado et al. 2009, severity 1.0) --------

const CVD: Record<'protan' | 'deutan' | 'tritan', number[]> = {
  protan: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deutan: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritan: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
}
export type Deficiency = keyof typeof CVD
export const DEFICIENCIES = Object.keys(CVD) as Deficiency[]

export function simulate(hex: string, kind: Deficiency): string {
  const m = CVD[kind]
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb
  const out: Rgb = [
    m[0]! * r + m[1]! * g + m[2]! * b,
    m[3]! * r + m[4]! * g + m[5]! * b,
    m[6]! * r + m[7]! * g + m[8]! * b,
  ]
  return rgbToHex(out.map((v) => toGamma(Math.min(1, Math.max(0, v)))) as Rgb)
}

export const normHue = (h: number) => ((h % 360) + 360) % 360
