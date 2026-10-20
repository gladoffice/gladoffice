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

const fromPalette = (p: Palette): ColourValues => ({
  light: setFrom(p, 'light'),
  dark: setFrom(p, 'dark'),
})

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
