// SPDX-License-Identifier: Apache-2.0
/** Colour options: the eight colour roles in a light and a dark set (docs/spec/stylepick.md 4.2). */
import { contrast, hexToOklch, maxChroma, oklchToHex } from '../core/color'
import { derivePalette, type Palette } from '../core/palette'
import type { ColourRole, ItemOption } from './types'

export type ColourSet = Record<ColourRole, string>
export interface ColourValues {
  light: ColourSet
  dark: ColourSet
}
export interface PaletteColours {
  ground: string
  panel: string
  text: string
  primary: string
  secondary: string
}

/** `share` of `b` mixed into `a` in OKLCH lightness and chroma, keeping a's hue. */
export function mix(a: string, b: string, share: number): string {
  const [la, ca, ha] = hexToOklch(a)
  const [lb, cb] = hexToOklch(b)
  return oklchToHex([la + (lb - la) * share, ca + (cb - ca) * share, ha])
}

/** Move `fg` away from `bg` in lightness until it reaches `min` contrast. */
function readableOn(fg: string, bg: string, min: number): string {
  const [l0, c, h] = hexToOklch(fg)
  let l = l0
  const step = hexToOklch(bg)[0] > 0.5 ? -0.02 : 0.02
  let out = fg
  for (let i = 0; i < 50 && contrast(out, bg) < min; i++) {
    l = Math.min(1, Math.max(0, l + step))
    out = oklchToHex([l, c, h])
  }
  return out
}

function setFrom(p: Palette, set: 'light' | 'dark'): ColourSet {
  const r = p[set]
  return {
    ground: r.ground,
    surface: r.panel,
    // the derivation checks ink against ground and then panel; the second pass can lose the first
    text: readableOn(r.ink, r.ground, 4.5),
    muted: readableOn(r.ink2, r.ground, 3),
    primary: r.accent,
    accent: r.accent2,
    accent2: readableOn(p.chart.categorical[2] ?? r.accent2, r.ground, 3),
    line: mix(r.ground, r.ink, 0.18),
  }
}

/**
 * The dark set with colour: where the core derived a near-black ground (L 0.19, chroma ≤ 0.02)
 * it becomes a deep tone of the primary's hue (a red style goes wine or brick, not black), and
 * the inks are made readable on it again. A palette designed dark keeps its own set.
 */
function richDark(light: ColourSet, dark: ColourSet): ColourSet {
  const [l, c0] = hexToOklch(dark.ground)
  if (l >= 0.23 || c0 > 0.021) return dark
  const [, cp, hue] = hexToOklch(light.primary)
  const c = Math.min(0.1, Math.max(0.025, cp * 0.7))
  const ground = oklchToHex([0.3, c, hue])
  const surface = oklchToHex([0.36, c * 0.85, hue])
  const ink = oklchToHex([0.95, Math.min(0.02, c), hue])
  const text = readableOn(readableOn(ink, surface, 4.5), ground, 4.5)
  return {
    ground,
    surface,
    text,
    muted: readableOn(dark.muted, ground, 3),
    primary: readableOn(dark.primary, ground, 3),
    accent: readableOn(dark.accent, ground, 3),
    accent2: readableOn(dark.accent2, ground, 3),
    line: mix(ground, text, 0.18),
  }
}

const fromPalette = (p: Palette): ColourValues => {
  const light = setFrom(p, 'light')
  return { light, dark: richDark(light, setFrom(p, 'dark')) }
}

export function rolesFromPalette(colours: PaletteColours, scheme: string): ColourValues {
  return fromPalette(derivePalette({ kind: 'source', scheme, palette: colours }))
}

/** A style's own colours, from the swatches of its stimulus pictures. */
export function colourFromSwatch(styleId: string, swatch: string[]): ItemOption<ColourValues> {
  return {
    id: `from-style:${styleId}`,
    name: { en: 'From the style', zh: '取自风格' },
    suits: {},
    values: fromPalette(derivePalette({ kind: 'source', scheme: 'from-image', swatch })),
  }
}

/** The ink of a hue that reads best on `ground`: a deep or a pale one. */
function inkOn(ground: string, hue: number): string {
  const dark = oklchToHex([0.2, 0.03, hue])
  const pale = oklchToHex([0.97, 0.012, hue])
  return contrast(dark, ground) >= contrast(pale, ground) ? dark : pale
}

/** A full-colour set on `ground`: inks by contrast, the other hues at 3:1 or more. */
function vividSet(ground: string, surface: string, hue: number): ColourSet {
  const text = readableOn(readableOn(inkOn(ground, hue), surface, 4.5), ground, 4.5)
  const other = (turn: number) => {
    const [l] = hexToOklch(ground)
    const h = (hue + turn) % 360
    return readableOn(
      oklchToHex([l > 0.6 ? 0.45 : 0.82, maxChroma(l > 0.6 ? 0.45 : 0.82, h) * 0.9, h]),
      ground,
      3,
    )
  }
  return {
    ground,
    surface,
    text,
    muted: readableOn(mix(text, ground, 0.35), ground, 3),
    primary: other(180),
    accent: other(120),
    accent2: other(240),
    line: mix(ground, text, 0.25),
  }
}

/**
 * A vivid option: the ground is the colour itself. `bright` is the hue at its most luminous
 * full chroma, `deep` a strong mid tone; the dark set is the hue deep (L 0.34).
 */
export function vividColour(hue: number, kind: 'bright' | 'deep'): ColourValues {
  let l = kind === 'bright' ? 0.9 : 0.6
  if (kind === 'bright') while (l > 0.66 && maxChroma(l, hue) < 0.14) l -= 0.01
  // yellows reach full colour only higher up: the deep tone climbs until it does
  else while (l < 0.75 && maxChroma(l, hue) * 0.95 < 0.13) l += 0.01
  const c = Math.min(0.22, maxChroma(l, hue) * 0.95)
  const ground = oklchToHex([l, c, hue])
  const surface = oklchToHex([Math.min(0.97, l + 0.06), c * 0.6, hue])
  const dc = Math.min(0.12, maxChroma(0.34, hue) * 0.9)
  return {
    light: vividSet(ground, surface, hue),
    dark: vividSet(oklchToHex([0.34, dc, hue]), oklchToHex([0.4, dc * 0.85, hue]), hue),
  }
}

const lightness = (hex: string) => hexToOklch(hex)[0]
const chromaOf = (hex: string) => hexToOklch(hex)[1]

/**
 * A style's own colours from its definition's authored swatch (the style fragment's `swatch`):
 * the lightest colour is the ground, the darkest the text, the most chromatic colour that reads
 * on the ground (3:1) the primary, and the other chromatic colours stay as they are for accent
 * and accent2 (fills: a De Stijl yellow stays yellow). The dark set is a deep tone of the
 * primary's hue with the same colours lifted until they read.
 */
export function colourFromDefinition(
  styleId: string,
  swatch: string[],
  o: { darkLed?: boolean } = {},
): ItemOption<ColourValues> {
  const cols = [...new Set(swatch.map((h) => h.toUpperCase()))]
  const byL = [...cols].sort((a, b) => lightness(a) - lightness(b) || (a < b ? -1 : 1))
  const lightest = byL.at(-1)!
  const darkest = byL[0]!
  const [, lc, lh] = hexToOklch(lightest)
  const ground = lightness(lightest) >= 0.8 ? lightest : oklchToHex([0.95, Math.min(0.02, lc), lh])
  const text = readableOn(darkest, ground, 4.5)
  const chromatic = cols
    .filter((c) => c !== lightest && c !== darkest && chromaOf(c) >= 0.04)
    .sort((a, b) => chromaOf(b) - chromaOf(a) || (a < b ? -1 : 1))
  const readable = chromatic.find((c) => contrast(c, ground) >= 3)
  const primary = readable ?? readableOn(chromatic[0] ?? text, ground, 3)
  const rest = chromatic.filter((c) => c !== readable)
  const accent = rest[0] ?? mix(primary, ground, 0.4)
  const accent2 = rest[1] ?? mix(accent, text, 0.3)
  const light: ColourSet = {
    ground,
    surface: mix(ground, text, 0.06),
    text,
    muted: readableOn(mix(text, ground, 0.45), ground, 3),
    primary,
    accent,
    accent2,
    line: mix(ground, text, 0.18),
  }
  // a dark-led style's darkest colour is its dark ground as authored (a record label's
  // near-black); else a dark colour the swatch names (ukiyo-e's Prussian blue), lifted to at
  // least L 0.22 so it still shows its hue; else one made from the primary's hue
  const own = o.darkLed && lightness(darkest) <= 0.35 ? darkest : undefined
  const authored =
    own ??
    cols
      .filter((h) => lightness(h) <= 0.42 && chromaOf(h) >= 0.025)
      .sort((a, b) => chromaOf(b) - chromaOf(a) || (a < b ? -1 : 1))[0]
  const [al, pc, ph] = hexToOklch(authored ?? primary)
  const dl = own ? al : authored ? Math.max(0.22, al) : 0.3
  // a style without colour keeps a neutral dark set (no hue to carry)
  const c = authored ? pc : pc < 0.04 ? 0 : Math.min(0.1, Math.max(0.025, pc * 0.7))
  const dg = own ?? (authored && al >= 0.22 ? authored : oklchToHex([dl, c, ph]))
  const ds = oklchToHex([dl + 0.06, c * 0.85, ph])
  const ink = readableOn(readableOn(oklchToHex([0.95, Math.min(0.02, c), ph]), ds, 4.5), dg, 4.5)
  const dark: ColourSet = {
    ground: dg,
    surface: ds,
    text: ink,
    muted: readableOn(mix(ink, dg, 0.45), dg, 3),
    primary: readableOn(primary, dg, 3),
    accent: readableOn(accent, dg, 3),
    accent2: readableOn(accent2, dg, 3),
    line: mix(dg, ink, 0.18),
  }
  return {
    id: `from-style:${styleId}`,
    name: { en: 'From the style', zh: '取自风格' },
    suits: {},
    values: { light, dark },
  }
}
