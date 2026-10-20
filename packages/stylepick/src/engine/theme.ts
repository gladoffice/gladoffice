// SPDX-License-Identifier: Apache-2.0
/** A deck's theme from the style (docs/spec/stylepick.md 5.8.9). */
import type { DocTheme } from '@gladoffice/artboard/model'
import { hexToOklch, oklchToHex } from '../core/color'
import type { ResolvedStyle } from './resolve'
import type { Roles } from './scheme'

/** `a` moved `share` of the way to `b` in OKLCH lightness and chroma, keeping a's hue. */
function toward(a: string, b: string, share: number): string {
  const [la, ca, ha] = hexToOklch(a)
  const [lb, cb] = hexToOklch(b)
  return oklchToHex([la + (lb - la) * share, ca + (cb - ca) * share, ha]).toLowerCase()
}

export function deckTheme(style: ResolvedStyle, r: Roles): DocTheme {
  return {
    name: style.name.en ?? style.id,
    colors: {
      dk1: r.text,
      lt1: r.ground,
      dk2: r.muted,
      lt2: r.surface,
      accent1: r.primary,
      accent2: r.accent,
      accent3: r.accent2,
      accent4: toward(r.primary, r.ground, 0.4),
      accent5: toward(r.accent, r.ground, 0.4),
      accent6: toward(r.accent2, r.ground, 0.4),
      hlink: r.primary,
      folHlink: r.accent,
    },
    fonts: { major: style.values.fonts.heading.family, minor: style.values.fonts.body.family },
  }
}
