// SPDX-License-Identifier: Apache-2.0
/**
 * The colour parsing and conversion the editors share (hex notation, HSL, and the pickers'
 * HSV); the design
 * module's OKLCH maths stays in packages/stylepick. No imports: it rides the FileMenu chunk
 * the editors open with (apps/web/config/shared-helpers.ts, editorHelpers).
 */

/** Channels 0-255, alpha 0-1. */
export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` (any case, spaces around ignored); null otherwise. */
export function parseHexColor(input: string): Rgba | null {
  const match = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(input.trim())
  if (!match) return null
  let digits = match[1]!
  if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join('')
  const byte = (at: number) => parseInt(digits.slice(at, at + 2), 16)
  return { r: byte(0), g: byte(2), b: byte(4), a: digits.length === 8 ? byte(6) / 255 : 1 }
}

const hex2 = (value: number) =>
  Math.round(Math.max(0, Math.min(255, value)))
    .toString(16)
    .padStart(2, '0')

/** `#rrggbb` (lowercase), or `#rrggbbaa` when translucent; channels are rounded and clamped. */
export function formatHex({
  r,
  g,
  b,
  a = 1,
}: {
  r: number
  g: number
  b: number
  a?: number
}): string {
  const base = `#${hex2(r)}${hex2(g)}${hex2(b)}`
  return a >= 1 ? base : `${base}${hex2(a * 255)}`
}

/** RGB 0-255 → [hue 0-360, saturation 0-1, lightness 0-1]. */
export function rgbToHsl(red: number, green: number, blue: number): [number, number, number] {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  if (max === min) return [0, 0, lightness]
  const delta = max - min
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let hue: number
  if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0)
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return [hue * 60, saturation, lightness]
}

/** [hue 0-360, saturation 0-1, lightness 0-1] → RGB 0-255, rounded. */
export function hslToRgb(
  hue: number,
  saturation: number,
  lightness: number,
): [number, number, number] {
  const channel = (offset: number): number => {
    const k = (offset + hue / 30) % 12
    const a = saturation * Math.min(lightness, 1 - lightness)
    return Math.round((lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255)
  }
  return [channel(0), channel(8), channel(4)]
}

/** RGB 0-255 → hue 0-360, saturation and value 0-1 (the colour pickers' square). */
export function rgbToHsv(
  red: number,
  green: number,
  blue: number,
): { h: number; s: number; v: number } {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let h = 0
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6)
    else if (max === g) h = 60 * ((b - r) / delta + 2)
    else h = 60 * ((r - g) / delta + 4)
  }
  return { h: h < 0 ? h + 360 : h, s: max === 0 ? 0 : delta / max, v: max }
}

/** Hue 0-360, saturation and value 0-1 → RGB 0-255, not rounded. */
export function hsvToRgb({ h, s, v }: { h: number; s: number; v: number }): {
  r: number
  g: number
  b: number
} {
  const chroma = v * s
  const section = h / 60
  const x = chroma * (1 - Math.abs((section % 2) - 1))
  const m = v - chroma
  let rgb: [number, number, number]
  if (section < 1) rgb = [chroma, x, 0]
  else if (section < 2) rgb = [x, chroma, 0]
  else if (section < 3) rgb = [0, chroma, x]
  else if (section < 4) rgb = [0, x, chroma]
  else if (section < 5) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255 }
}
