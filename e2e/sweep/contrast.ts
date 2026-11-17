// SPDX-License-Identifier: Apache-2.0
// Colour contrast for the UI sweep (docs/testing/ui-sweep.md, Findings): WCAG 2 relative
// luminance on computed CSS colours. Pure: tools/tests/ui-sweep.test.mjs imports it under Node.

/** red, green, blue 0–255 and alpha 0–1 */
type Rgba = [number, number, number, number]

/** `rgb(…)`, `rgba(…)`, `color(srgb …)` or `transparent`, as computed styles give them */
export function parseColor(text: string): Rgba | null {
  const value = text.trim().toLowerCase()
  if (value === 'transparent') return [0, 0, 0, 0]
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(
    value,
  )
  if (rgb) return [+rgb[1], +rgb[2], +rgb[3], alpha(rgb[4])]
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(
    value,
  )
  if (srgb) return [+srgb[1] * 255, +srgb[2] * 255, +srgb[3] * 255, alpha(srgb[4])]
  return null
}

function alpha(text: string | undefined): number {
  if (text === undefined) return 1
  return text.endsWith('%') ? parseFloat(text) / 100 : parseFloat(text)
}

/** `top` drawn over an opaque `bottom` */
function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1) as Rgba
}

/**
 * The colour behind a text: its backgrounds from the nearest out, drawn over each other
 * until one is opaque. Null when none is (the canvas behind is not known).
 */
export function composite(layers: Rgba[]): Rgba | null {
  const opaque = layers.findIndex((layer) => layer[3] >= 1)
  if (opaque < 0) return null
  let colour = layers[opaque]
  for (let i = opaque - 1; i >= 0; i--) colour = over(layers[i], colour)
  return colour
}

const channel = (value: number) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function luminance([r, g, b]: Rgba): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrastRatio(a: Rgba, b: Rgba): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

/** WCAG large text: 18 pt (24 px), or 14 pt (18.66 px) bold */
export function isLargeText(fontSizePx: number, fontWeight: number): boolean {
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700)
}

/** the ratio a text needs: 3 for large text, else 4.5 */
export const requiredRatio = (fontSizePx: number, fontWeight: number) =>
  isLargeText(fontSizePx, fontWeight) ? 3 : 4.5

/**
 * The contrast of a text over its background layers, with its own opacity (the product of
 * its and its ancestors' `opacity`) applied to the text colour. Null when not judged.
 */
export function textContrast(
  color: string,
  backgrounds: string[],
  opacity = 1,
): { ratio: number; fg: Rgba; bg: Rgba } | null {
  const fg = parseColor(color)
  const layers = backgrounds.map(parseColor)
  if (!fg || layers.some((layer) => !layer)) return null
  const bg = composite(layers as Rgba[])
  if (!bg) return null
  const seen = over([fg[0], fg[1], fg[2], fg[3] * opacity], bg)
  return { ratio: contrastRatio(seen, bg), fg: seen, bg }
}

export const hex = ([r, g, b]: Rgba) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
