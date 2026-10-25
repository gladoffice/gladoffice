// SPDX-License-Identifier: Apache-2.0
/**
 * Turn the colour part of a profile into role colours (design SPEC sections 3.5 and 6),
 * one light and one dark set, plus semantic colours, chart colours and a CVD check.
 */
import {
  CONTRAST,
  contrast,
  DEFICIENCIES,
  ensureContrast,
  hexToOklch,
  maxChroma,
  normHue,
  oklabDistance,
  oklchToHex,
  simulate,
  type Deficiency,
  type Oklch,
} from './color'

export type Role = 'ground' | 'panel' | 'ink' | 'ink2' | 'accent' | 'accent2'
export type Roles = Record<Role, string>

export interface ToneSpec {
  id: string
  L: [number, number]
  C: [number, number] | string
}
export interface NeutralSpec {
  id: string
  hue?: [number, number] | string
  C: [number, number] | number
}

/** What the profile says about colour (design SPEC section 10, `color`). */
export interface ColorChoice {
  scheme: string
  kind: 'full' | 'limited' | 'source'
  tone?: ToneSpec | null
  hue?: number | null
  neutral?: NeutralSpec | null
  /** Curated palette colours by role, or a style/image palette as a list. */
  palette?: {
    ground: string
    panel: string
    text: string
    primary: string
    secondary: string
  } | null
  swatch?: string[] | null
  substrate?: string | null
  inks?: string[] | null
  /** Index of an ink too light for text (inks rule 4). */
  lightInkIndex?: number | null
  colorblindSafe?: boolean
}

export interface Palette {
  light: Roles
  dark: Roles
  /** Extra inks beyond accent and accent2 (tri-ink), in order. */
  extraInks: string[]
  semantic: Record<'success' | 'warning' | 'error' | 'info', { light: string; dark: string }>
  chart: { categorical: string[]; sequential: string[]; diverging: string[] }
  cvd: { deficiency: Deficiency; pairs: [number, number][] }[]
  contrast: { pair: string; light: number; dark: number }[]
}

const mid = (r: [number, number]) => (r[0] + r[1]) / 2
const CHARCOAL = '#30343A'

function neutralOf(n: NeutralSpec | null | undefined, hue: number): { h: number; c: number } {
  if (!n) return { h: hue, c: 0.008 }
  const c = typeof n.C === 'number' ? n.C : mid(n.C)
  const h = Array.isArray(n.hue) ? mid(n.hue) : n.hue ? hue : 0
  return { h, c }
}

function toneOf(t: ToneSpec | null | undefined, hue: number): Oklch {
  if (!t) return [0.6, 0.14, hue]
  const L = mid(t.L)
  let h = hue
  let C = Array.isArray(t.C) ? mid(t.C) : maxChroma(L, hue)
  if (t.id === 'earth') {
    // earth tones gather toward ochre, brown and olive; cool hues lose chroma
    const warm = h >= 30 && h <= 110
    if (!warm) C *= 0.6
    if (h > 110 && h < 200) h = Math.max(100, h - 30)
  }
  return [L, C, h]
}

/** The second colour of a full scheme, relative to the main hue. */
function accent2Of(scheme: string, [l, c, h]: Oklch): Oklch {
  switch (scheme) {
    case 'monochromatic':
    case 'committed':
      return [l > 0.55 ? l - 0.22 : l + 0.22, c * 0.8, h]
    case 'analogous':
      return [l, c, normHue(h + 40)]
    case 'complementary':
    case 'drenched':
      return [l, c, normHue(h + 180)]
    case 'split-complementary':
      return [l, c, normHue(h + 150)]
    case 'triadic':
      return [l, c, normHue(h + 120)]
    case 'tetradic':
      return [l, c, normHue(h + 90)]
    default:
      return [0.45, 0.02, h] // neutral-accent: a darker neutral
  }
}

/** Secondary text: ink moved toward the ground while it still reads at 4.5:1. */
function ink2Of(ink: string, ground: string): string {
  const [l, c, h] = hexToOklch(ink)
  const [lg] = hexToOklch(ground)
  let best = ink
  for (let t = 0.05; t <= 0.6; t += 0.05) {
    const candidate = oklchToHex([l + (lg - l) * t, c * 0.8, h])
    if (contrast(candidate, ground) >= CONTRAST.body) best = candidate
    else break
  }
  return best
}

function finishRoles(r: Omit<Roles, 'ink2'> & { ink2?: string }): Roles {
  const ink = ensureContrast(ensureContrast(r.ink, r.ground, CONTRAST.body), r.panel, CONTRAST.body)
  return {
    ground: r.ground,
    panel: r.panel,
    ink,
    ink2: ensureContrast(r.ink2 ?? ink2Of(ink, r.ground), r.ground, CONTRAST.body),
    accent: ensureContrast(r.accent, r.ground, CONTRAST.large),
    accent2: ensureContrast(r.accent2, r.ground, CONTRAST.large),
  }
}

/** A dark set derived from the light one (SPEC 6.7): tinted ground L 0.15–0.22, never pure black. */
function darkFrom(light: Roles, hue: number, chromaHint: number): Roles {
  const c = Math.min(0.02, chromaHint * 0.25 + 0.006)
  const ground = oklchToHex([0.19, c, hue])
  const panel = oklchToHex([0.25, c, hue])
  const lift = (hex: string, target: number) => {
    const [l, cc, h] = hexToOklch(hex)
    return oklchToHex([Math.max(l, target), cc, h])
  }
  return finishRoles({
    ground,
    panel,
    ink: oklchToHex([0.94, Math.min(0.015, c), hue]),
    accent: lift(light.accent, 0.68),
    accent2: lift(light.accent2, 0.68),
  })
}

/** Light ground for a light-on-dark curated or drenched palette is not needed: dark sets come from darkFrom. */
function fullScheme(choice: ColorChoice): { light: Roles; hue: number; chroma: number } {
  const hue = choice.hue ?? 250
  const main = toneOf(choice.tone, hue)
  const n = neutralOf(choice.neutral, hue)
  const accent = oklchToHex(main)
  const accent2 = oklchToHex(accent2Of(choice.scheme, main))
  if (choice.scheme === 'drenched') {
    const groundDark = main[0] < 0.5
    return {
      hue,
      chroma: main[1],
      light: finishRoles({
        ground: accent,
        panel: oklchToHex([main[0] + (groundDark ? 0.06 : -0.05), main[1], hue]),
        ink: oklchToHex([groundDark ? 0.96 : 0.2, 0.02, hue]),
        accent: oklchToHex(accent2Of('complementary', [groundDark ? 0.75 : 0.35, main[1], hue])),
        accent2: oklchToHex([groundDark ? 0.85 : 0.3, main[1] * 0.5, hue]),
      }),
    }
  }
  return {
    hue,
    chroma: main[1],
    light: finishRoles({
      ground: oklchToHex([0.975, n.c, n.h]),
      panel: oklchToHex([0.935, n.c * 1.4, n.h]),
      ink: oklchToHex([0.22, Math.min(0.03, n.c * 2), n.h]),
      accent,
      accent2,
    }),
  }
}

function limitedScheme(choice: ColorChoice): {
  light: Roles
  hue: number
  chroma: number
  extra: string[]
} {
  const paper = choice.substrate ?? '#FAFAF7'
  const blackPaper = hexToOklch(paper)[0] < 0.3
  const inks = choice.inks ?? []
  const panel = blackPaper
    ? oklchToHex([0.27, 0.005, 0])
    : (() => {
        const [l, c, h] = hexToOklch(paper)
        return oklchToHex([l - 0.04, c, h])
      })()
  if (choice.scheme === 'bw' || !inks.length) {
    const ink = blackPaper ? '#F2F2EE' : '#1E1E1E'
    return {
      hue: 0,
      chroma: 0,
      extra: [],
      light: finishRoles({
        ground: paper,
        panel,
        ink,
        accent: ink,
        accent2: blackPaper ? '#9A9A96' : '#5A5A5A',
      }),
    }
  }
  const textInk = (() => {
    if (blackPaper) return [...inks].sort((a, b) => hexToOklch(b)[0] - hexToOklch(a)[0])[0]!
    const usable = inks.filter((_, i) => i !== choice.lightInkIndex)
    const darkest = [...usable].sort((a, b) => hexToOklch(a)[0] - hexToOklch(b)[0])[0]
    return darkest && contrast(darkest, paper) >= CONTRAST.body ? darkest : CHARCOAL
  })()
  const [l0, c0, h0] = hexToOklch(inks[0]!)
  const accent2 = inks[1] ?? oklchToHex([l0 > 0.5 ? l0 - 0.25 : l0 + 0.25, c0 * 0.6, h0]) // a tint of the one ink
  return {
    hue: h0,
    chroma: c0,
    extra: inks.slice(2),
    light: finishRoles({ ground: paper, panel, ink: textInk, accent: inks[0]!, accent2 }),
  }
}

/** Curated palettes map roles directly (SPEC 3.5); style and image palettes assign roles by lightness and chroma. */
function sourceScheme(choice: ColorChoice): { light: Roles; hue: number; chroma: number } {
  if (choice.palette) {
    const p = choice.palette
    const [, c, h] = hexToOklch(p.primary)
    return {
      hue: h,
      chroma: c,
      light: finishRoles({
        ground: p.ground,
        panel: p.panel,
        ink: p.text,
        accent: p.primary,
        accent2: p.secondary,
      }),
    }
  }
  const sw = choice.swatch?.length ? choice.swatch : ['#F4F1EA', '#2B2B2B', '#8C8C8C']
  const lch = sw.map((hex) => ({ hex, lch: hexToOklch(hex) }))
  const ground = [...lch].sort((a, b) => b.lch[0] - b.lch[1] * 3 - (a.lch[0] - a.lch[1] * 3))[0]!
  const rest = lch.filter((x) => x !== ground)
  const ink = [...rest].sort((a, b) => a.lch[0] - b.lch[0])[0] ?? ground
  const byChroma = rest.filter((x) => x !== ink).sort((a, b) => b.lch[1] - a.lch[1])
  const accent = byChroma[0] ?? ink
  const accent2 = byChroma[1] ?? accent
  const [lg, cg, hg] = ground.lch
  return {
    hue: accent.lch[2],
    chroma: accent.lch[1],
    light: finishRoles({
      ground: ground.hex,
      panel: oklchToHex([lg > 0.5 ? lg - 0.04 : lg + 0.06, cg, hg]),
      ink: ink.hex,
      accent: accent.hex,
      accent2: accent2.hex,
    }),
  }
}

const SEMANTIC = { success: 145, warning: 75, error: 25, info: 250 } as const

export function derivePalette(choice: ColorChoice): Palette {
  const base =
    choice.kind === 'limited'
      ? limitedScheme(choice)
      : choice.kind === 'source'
        ? { ...sourceScheme(choice), extra: [] as string[] }
        : { ...fullScheme(choice), extra: [] as string[] }
  const light = base.light
  const lightGroundL = hexToOklch(light.ground)[0]
  // A palette whose own ground is dark already is the dark set; derive a light one for it.
  const dark = lightGroundL < 0.4 ? light : darkFrom(light, base.hue, base.chroma)
  const lightSet =
    lightGroundL < 0.4
      ? finishRoles({
          ground: oklchToHex([0.97, 0.008, base.hue]),
          panel: oklchToHex([0.93, 0.012, base.hue]),
          ink: oklchToHex([0.22, 0.02, base.hue]),
          accent: light.accent,
          accent2: light.accent2,
        })
      : light

  const toneL = choice.tone ? mid(choice.tone.L) : 0.6
  const toneC = choice.tone && Array.isArray(choice.tone.C) ? mid(choice.tone.C) : 0.14
  const semantic = Object.fromEntries(
    Object.entries(SEMANTIC).map(([k, h]) => {
      const hex = oklchToHex([Math.min(0.7, Math.max(0.45, toneL)), Math.max(0.1, toneC), h])
      return [
        k,
        {
          light: ensureContrast(hex, lightSet.ground, CONTRAST.body),
          dark: ensureContrast(hex, dark.ground, CONTRAST.body),
        },
      ]
    }),
  ) as Palette['semantic']

  const chart = chartColours(
    lightSet.accent,
    base.extra.length ? 8 : 6,
    choice.colorblindSafe ?? false,
  )
  const cvd = DEFICIENCIES.map((deficiency) => {
    const sim = chart.categorical.map((c) => simulate(c, deficiency))
    const pairs: [number, number][] = []
    for (let i = 0; i < sim.length - 1; i++)
      if (oklabDistance(sim[i]!, sim[i + 1]!) < 0.08) pairs.push([i, i + 1])
    return { deficiency, pairs }
  })

  const pairs: [string, keyof Roles, keyof Roles][] = [
    ['ink / ground', 'ink', 'ground'],
    ['ink / panel', 'ink', 'panel'],
    ['ink2 / ground', 'ink2', 'ground'],
    ['accent / ground', 'accent', 'ground'],
    ['accent2 / ground', 'accent2', 'ground'],
  ]
  const round = (x: number) => Math.round(x * 100) / 100
  return {
    light: lightSet,
    dark,
    extraInks: base.extra,
    semantic,
    chart,
    cvd,
    contrast: pairs.map(([pair, a, b]) => ({
      pair,
      light: round(contrast(lightSet[a], lightSet[b])),
      dark: round(contrast(dark[a], dark[b])),
    })),
  }
}

/**
 * Chart colours (SPEC 6.8): categorical hues evenly spaced from the accent with alternating
 * lightness; sequential 7 steps light to dark; diverging 7 steps accent → neutral → complement.
 * The colour-blind-friendly variant spreads lightness wider and leans on it.
 */
export function chartColours(accent: string, n: number, cvdSafe: boolean) {
  const [, c, h] = hexToOklch(accent)
  const C = Math.max(0.09, Math.min(0.17, c))
  const categorical = Array.from({ length: n }, (_, i) => {
    const L = cvdSafe ? 0.35 + (0.5 * i) / (n - 1) : i % 2 ? 0.72 : 0.52
    return oklchToHex([L, C, normHue(h + (360 / n) * i)])
  })
  const sequential = Array.from({ length: 7 }, (_, i) =>
    oklchToHex([0.93 - i * 0.1, 0.03 + i * 0.02, h]),
  )
  const diverging = [0.4, 0.55, 0.72, 0.93, 0.72, 0.55, 0.4].map((L, i) =>
    i === 3
      ? oklchToHex([L, 0.01, h])
      : oklchToHex([L, C * (i === 2 || i === 4 ? 0.6 : 1), i < 3 ? h : normHue(h + 180)]),
  )
  return { categorical, sequential, diverging }
}
