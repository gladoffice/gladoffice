// SPDX-License-Identifier: Apache-2.0
/**
 * The colour parsing and conversion the editors share: CSS colour text (hex, rgb(), hsl()
 * and the CSS names) to channels and back, and the pickers' HSV. The design module's OKLCH
 * maths stays in packages/stylepick.
 */
import { CSS_COLORS } from '@gladoffice/ui/css-colors'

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

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))

/** A number, or a percentage of `whole`; NaN for anything else. */
function amount(text: string, whole: number): number {
  return text.endsWith('%') ? (Number(text.slice(0, -1)) / 100) * whole : Number(text || NaN)
}

/**
 * Any CSS colour the editors read: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()`/`rgba()`
 * and `hsl()`/`hsla()` (commas or spaces, an optional `/ alpha`, numbers or percentages) and
 * the CSS colour names, in any case. Channels 0-255 and alpha 0-1, clamped, not rounded.
 * Null for anything else, `transparent` and `currentColor` included (they are no colour of
 * their own).
 */
export function parseColor(input: string): Rgba | null {
  const text = input.trim().toLowerCase()
  if (Object.hasOwn(CSS_COLORS, text)) return parseHexColor(`#${CSS_COLORS[text]}`)
  if (text.startsWith('#')) return parseHexColor(text)
  const match = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(text)
  if (!match) return null
  const parts = match[2]!.split(/[\s,/]+/).filter(Boolean)
  if (parts.length < 3 || parts.length > 4) return null
  const a = clamp(parts[3] === undefined ? 1 : amount(parts[3], 1), 1)
  if (match[1]!.startsWith('rgb')) {
    const [r, g, b] = parts.map((part) => clamp(amount(part, 255), 255))
    return [r, g, b, a].some(Number.isNaN) ? null : { r: r!, g: g!, b: b!, a }
  }
  const hue = Number(parts[0]!.replace(/deg$/, '') || NaN)
  const [s, l] = parts
    .slice(1, 3)
    .map((part) => (part.endsWith('%') ? clamp(amount(part, 1), 1) : NaN))
  if ([hue, s!, l!, a].some(Number.isNaN)) return null
  // HSL → HSV, then the pickers' conversion
  const v = l! + s! * Math.min(l!, 1 - l!)
  const rgb = hsvToRgb({ h: ((hue % 360) + 360) % 360, s: v === 0 ? 0 : 2 * (1 - l! / v), v })
  return { ...rgb, a }
}

const byte = (value: number) => Math.round(clamp(value, 255)).toString(16).padStart(2, '0')

/** `#rrggbb`, or `#rrggbbaa` when translucent; channels rounded and clamped. */
export function formatColor({ r, g, b, a }: Rgba): string {
  const base = `#${byte(r)}${byte(g)}${byte(b)}`
  return a >= 1 ? base : `${base}${byte(a * 255)}`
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
