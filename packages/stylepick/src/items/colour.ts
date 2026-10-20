// SPDX-License-Identifier: Apache-2.0
/** Colour options: the eight colour roles in a light and a dark set (docs/spec/stylepick.md 4.2). */
import { contrast, hexToOklch, oklchToHex } from '../core/color'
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
function mix(a: string, b: string, share: number): string {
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
