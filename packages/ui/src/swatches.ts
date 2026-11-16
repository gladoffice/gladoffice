// SPDX-License-Identifier: Apache-2.0
// Named swatches of SVG assets (docs/spec/svg-asset-library.md, 3): HSL conversion and the
// recolour rule shared by the SVG Vector editor's swatch panel and the artboard's native
// asset groups. Pure, no DOM.

/** h, s and l in 0–1 */
export interface Hsl {
  h: number
  s: number
  l: number
}

export type SwatchTone = 'shade' | 'deep' | 'light' | 'rim'

export interface Swatch {
  id: string
  /** #rrggbb */
  color: string
  tones?: Partial<Record<SwatchTone, string>>
}

/** HSL of red, green and blue in 0–1. */
export function rgbToHsl(r: number, g: number, b: number): Hsl {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: h / 6, s, l }
}

function channel(p: number, q: number, t: number): number {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

/** #rrggbb (lower case) of an HSL colour. */
export function hslToHex({ h, s, l }: Hsl): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const rgb = s === 0 ? [l, l, l] : [h + 1 / 3, h, h - 1 / 3].map((t) => channel(p, q, t))
  return `#${rgb
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** HSL of #rrggbb, or null when it is not one. */
export function hexToHsl(hex: string): Hsl | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return rgbToHsl(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/**
 * The swatch with a new base colour. Each tone keeps its offset from the base in HSL: the
 * hue turned by the same angle, saturation and lightness moved by the same amount and
 * clamped, so a shadow stays a shadow of the new colour.
 */
export function recolourSwatch(swatch: Swatch, color: string): Swatch {
  const from = hexToHsl(swatch.color)
  const to = hexToHsl(color)
  if (!from || !to) return swatch
  const next: Swatch = { ...swatch, color: hslToHex(to) }
  if (swatch.tones) {
    next.tones = {}
    for (const [tone, value] of Object.entries(swatch.tones) as [SwatchTone, string][]) {
      const t = hexToHsl(value)
      if (!t) continue
      next.tones[tone] = hslToHex({
        h: (((to.h + t.h - from.h) % 1) + 1) % 1,
        s: clamp01(to.s + t.s - from.s),
        l: clamp01(to.l + t.l - from.l),
      })
    }
  }
  return next
}

/** The colour a `data-gladoffice-swatch` reference (`id` or `id.tone`) names, or null. */
export function swatchColor(swatches: readonly Swatch[], ref: string): string | null {
  const [id, tone] = ref.split('.')
  const swatch = swatches.find((s) => s.id === id)
  if (!swatch) return null
  if (!tone) return swatch.color
  return swatch.tones?.[tone as SwatchTone] ?? null
}
