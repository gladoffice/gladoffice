// SPDX-License-Identifier: Apache-2.0
// Convert sRGB pixels to and from perceptual OKLab coordinates.
import type { Rgb, Rgba } from './types'

type Oklab = [number, number, number]

const LINEAR = Float64Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
})

function writeOklab(
  r: number,
  g: number,
  b: number,
  out: Oklab | Float32Array,
  index: number,
): void {
  const red = LINEAR[r]!
  const green = LINEAR[g]!
  const blue = LINEAR[b]!
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  out[index] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  out[index + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  out[index + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
}

export function srgbToOklab(r: number, g: number, b: number): Oklab {
  const out: Oklab = [0, 0, 0]
  writeOklab(r, g, b, out, 0)
  return out
}

function srgbByte(linear: number): number {
  const value = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055
  return Math.min(255, Math.max(0, Math.round(value * 255)))
}

export function oklabToSrgb(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    srgbByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    srgbByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    srgbByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}

export function deltaE(a: Readonly<Oklab>, b: Readonly<Oklab>): number {
  return 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function oklabPixels({ width, height, data }: Rgba): Float32Array {
  const out = new Float32Array(width * height * 3)
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    writeOklab(data[i]!, data[i + 1]!, data[i + 2]!, out, j)
  }
  return out
}
