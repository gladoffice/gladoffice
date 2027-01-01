// SPDX-License-Identifier: Apache-2.0
// A document's colours moved onto a palette (docs/spec/agent-editors.md, Recolour a deck): the
// Recolor panel and recolorDesign of a design, recolorDeck of a .pptx. Colours are "#rrggbb".

type Channels = readonly [red: number, green: number, blue: number]

const channels = (hex: string): Channels => {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return [n >> 16, (n >> 8) & 255, n & 255]
}

/** perceived lightness 0..1 */
export const lightness = ([r, g, b]: Channels): number => (0.299 * r + 0.587 * g + 0.114 * b) / 255

/** 0..1, the largest less the smallest channel: low values are neutrals */
export const colourfulness = (c: Channels): number => (Math.max(...c) - Math.min(...c)) / 255

const light = (hex: string) => lightness(channels(hex))
const darkestFirst = (colors: readonly string[]) => [...colors].sort((a, b) => light(a) - light(b))

/** `t` is the share of `b` */
function mix(a: string, b: string, t: number): string {
  const [x, y] = [channels(a), channels(b)]
  const byte = (i: number) => Math.round(x[i]! + (y[i]! - x[i]!) * t)
  return `#${[0, 1, 2].map((i) => byte(i).toString(16).padStart(2, '0')).join('')}`
}

/**
 * Neutrals carry legibility: greys, plus tinted papers (cream, ivory) and tinted inks
 * (navy-black, forest-black).
 */
export function isNeutral(hex: string): boolean {
  const ch = colourfulness(channels(hex))
  const l = light(hex)
  return ch < 0.14 || (l > 0.84 && ch < 0.32) || (l < 0.16 && ch < 0.32)
}

/** each colour to the target of its lightness rank, the darkest to the darkest */
function byRank(colors: readonly string[], targets: readonly string[]): Map<string, string> {
  const map = new Map<string, string>()
  if (!targets.length) return map
  const last = targets.length - 1
  darkestFirst(colors).forEach((c, i) => {
    const at =
      colors.length === 1
        ? Math.floor(targets.length / 2)
        : Math.round((i * last) / (colors.length - 1))
    map.set(c, targets[at]!)
  })
  return map
}

/** Accent colours onto a palette by lightness rank; neutrals are left alone. */
export const paletteMapping = (
  colors: readonly string[],
  palette: readonly string[],
): Map<string, string> =>
  byRank(
    colors.filter((c) => !isNeutral(c)),
    darkestFirst(palette),
  )

/**
 * Every colour, the paper and ink neutrals too, moves to the palette by lightness rank, both
 * ends on believable text and background colours (`extendedPalette`).
 */
export const wholePaletteMapping = (
  colors: readonly string[],
  palette: readonly string[],
): Map<string, string> => byRank(colors, extendedPalette(palette))

/** the darkest and lightest greys at these limits, #404040 and #d9d9d9, are 7:1 apart */
const INK_LIGHTNESS = 0.25
const PAPER_LIGHTNESS = 0.85

/** the palette from dark to light, with an ink and a paper colour made where it has none */
export function extendedPalette(palette: readonly string[]): string[] {
  if (!palette.length) return []
  const sorted = darkestFirst(palette)
  const [first, last] = [sorted[0]!, sorted.at(-1)!]
  return [
    ...(light(first) > INK_LIGHTNESS ? [mix(first, '#000000', 0.6)] : []),
    ...sorted,
    ...(light(last) < PAPER_LIGHTNESS ? [mix(last, '#ffffff', 0.85)] : []),
  ]
}

/** by hue as well as by light, so not the contrast ratio */
function distance(a: string, b: string): number {
  const [x, y] = [channels(a), channels(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/**
 * Colours that stand side by side (a chart's series, a theme's accents) stay apart: one that
 * would come out like another, or like one of `fixed` (the ground, a neighbour that follows the
 * theme), takes the palette's colour that stands out most from those taken, and a tint once the
 * palette has no more.
 */
export function keepApart(
  colors: readonly string[],
  to: (color: string) => string,
  fixed: readonly string[],
  palette: readonly string[],
): Map<string, string> {
  const taken = [...fixed]
  const own = new Map<string, string>()
  for (const color of colors) {
    if (own.has(color)) continue
    const wanted = to(color)
    const apart = (c: string) => Math.min(...taken.map((t) => distance(c, t)))
    const free = (cs: readonly string[]) =>
      cs.filter((c) => apart(c) > 40).sort((a, b) => apart(b) - apart(a))[0]
    const tints = ['#000000', '#ffffff'].flatMap((end) =>
      [0.3, 0.5, 0.7].map((t) => mix(wanted, end, t)),
    )
    own.set(color, apart(wanted) > 0 ? wanted : (free(palette) ?? free(tints) ?? wanted))
    taken.push(own.get(color)!)
  }
  return own
}
