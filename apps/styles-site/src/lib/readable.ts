// SPDX-License-Identifier: Apache-2.0
// A colour set made readable (docs/spec/styles-site.md, Each style page wears its own style),
// and a template's set calmed for a whole page (Today's style, colours).
import { ensureContrast, hexToOklch, luminance, oklchToHex } from '@gladoffice/stylepick/core/color'

/** Text on the ground and on surfaces passes 4.5:1, accents 3:1 (styles-site.md, Theme). */
export function readable(set: Record<string, string>): Record<string, string> {
  const out = { ...set }
  for (const role of ['text', 'muted']) {
    out[role] = ensureContrast(out[role]!, out.ground!, 4.5)
    out[role] = ensureContrast(out[role]!, out.surface!, 4.5)
  }
  for (const role of ['primary', 'accent']) out[role] = ensureContrast(out[role]!, out.ground!, 3)
  return out
}

const ROLES = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

/**
 * A readable set as CSS variables, with two that follow from it: the primary as large text on
 * the surface (3:1), and how a picture is printed on the primary under words in the ground's
 * colour: darker under a light ground, lighter under a dark one.
 */
export const colourVars = (set: Record<string, string>): string =>
  [
    ...ROLES.map((role) => `--s-${role}:${set[role]}`),
    `--s-primary-p:${ensureContrast(set.primary!, set.surface!, 3)}`,
    `--s-print:${luminance(set.ground!) > luminance(set.primary!) ? 'multiply' : 'screen'}`,
  ].join(';')

/** `hex` with its OKLCH lightness in [lo, hi] and chroma at most `cmax`; unchanged if it is */
function fit(hex: string, lo: number, hi: number, cmax: number): string {
  const [l, c, h] = hexToOklch(hex)
  if (l >= lo && l <= hi && c <= cmax) return hex
  return oklchToHex([Math.min(hi, Math.max(lo, l)), Math.min(c, cmax), h])
}

const chroma = (hex: string) => hexToOklch(hex)[1]

/** the chroma a band colour needs to become the accent */
const SIGNATURE = 0.06
/** grounds' and surfaces' largest chroma */
const CALM = 0.035

/**
 * A template's colour set calmed for a whole page (styles-site.md, Today's style, colours):
 * near-neutral grounds of the mode's lightness, the template's most saturated colour kept as
 * the accent, text of the mode's polarity, and every pair at WCAG AA.
 */
export function calm(set: Record<string, string>, mode: 'light' | 'dark'): Record<string, string> {
  const out = { ...set }
  const light = mode === 'light'

  // the template's colour: the set's most saturated, kept as the accent when the accent is grey
  const loudest = ['primary', 'accent', 'surface', 'ground', 'accent2', 'muted']
    .map((role) => set[role]!)
    .sort((a, b) => chroma(b) - chroma(a))[0]!
  const strong = chroma(loudest) >= SIGNATURE
  const weak = (hex: string) => strong && chroma(hex) < chroma(loudest) / 2
  if (weak(out.primary!)) out.primary = loudest
  if (weak(out.accent!)) out.accent = out.primary!
  if (weak(out.accent2!)) out.accent2 = out.accent!

  // calm grounds: near-neutral tints of the mode's lightness
  out.ground = light ? fit(out.ground!, 0.93, 0.99, CALM) : fit(out.ground!, 0.17, 0.26, CALM)
  const g = hexToOklch(out.ground)[0]
  out.surface = light
    ? fit(out.surface!, g - 0.06, 1, CALM)
    : fit(out.surface!, Math.max(0, g - 0.04), g + 0.08, CALM)

  // text of the mode's polarity, nearly grey; lines a quiet step from the ground
  out.text = light ? fit(out.text!, 0, 0.35, 0.06) : fit(out.text!, 0.9, 1, 0.06)
  out.muted = light ? fit(out.muted!, 0, 0.5, 0.08) : fit(out.muted!, 0.75, 1, 0.08)
  out.line = light
    ? fit(out.line!, Math.max(0, g - 0.3), g - 0.1, 0.08)
    : fit(out.line!, g + 0.1, g + 0.3, 0.08)

  // every pair at AA: ground and surface share a polarity, so each step keeps the last
  const reach = (role: string, ground: number, surface: number) => {
    out[role] = ensureContrast(out[role]!, out.ground!, ground)
    out[role] = ensureContrast(out[role]!, out.surface!, surface)
  }
  reach('text', 4.5, 4.5)
  reach('muted', 4.5, 4.5)
  reach('primary', 4.5, 3)
  reach('accent', 4.5, 3)
  reach('accent2', 3, 1)
  return out
}
