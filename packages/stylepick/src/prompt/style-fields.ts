// SPDX-License-Identifier: Apache-2.0
/**
 * A style's numeric prompt fields and the "Before you finish, check" list (docs/spec/stylepick.md
 * 8.1, Prompt fields and Final check): each colour role's share of the area, the type behaviour
 * per tier, and a check list made from the data a prompt already states. Tool-agnostic: it names
 * no GladOffice tool.
 */
import { contrast } from '../core/color'
import type { NeverFlag, NeverHue } from '../items/types'
import { AA, designTokens, type ColourToken, type Scheme } from '../tokens/tokens'
import type { PromptScript, PromptStrings, StylePromptData } from './style-prompt'

/** the palette roles of a style's colour sets, in the order prompts list them */
export const PALETTE_ROLES = [
  'ground',
  'surface',
  'text',
  'muted',
  'primary',
  'accent',
  'accent2',
  'line',
] as const
export type PaletteRole = (typeof PALETTE_ROLES)[number]

export const TYPE_TIERS = ['display', 'heading', 'label', 'body'] as const
export type TypeTier = (typeof TYPE_TIERS)[number]
export const TYPE_CASES = ['upper', 'lower', 'title', 'sentence', 'small-caps'] as const
export type TypeCase = (typeof TYPE_CASES)[number]

/** One tier's type behaviour. */
export interface PromptTypeTier {
  /** letter spacing in em, -0.1 to 0.3 */
  tracking: number
  case: TypeCase
  /** unitless line height, 0.8 to 2.2 */
  lineHeight: number
}

/** A style's type behaviour: its scale ratio and its tiers. */
export type PromptType = { ratio: number } & Partial<Record<TypeTier, PromptTypeTier>>

/** each role's share of a design's area, 0 to 1, the shares summing to at most 1 */
export type PromptArea = Partial<Record<PaletteRole, number>>

/** A style's numeric prompt fields, the same in every language; every one optional. */
export interface StyleFields {
  area?: PromptArea
  type?: PromptType
}

/** The fixed words of the type tiers, the strongest-moves line and the final check list. */
export interface CheckStrings {
  /** one line for user and template prompts: where the style's strongest moves go */
  strongest: string
  /** `{pct}`: a role's share of the area */
  share: string
  /** `{ratio}` */
  ratio: string
  tiers: Record<TypeTier, string>
  cases: Record<TypeCase, string>
  /** `{tier}`, `{case}`, `{tracking}`, `{leading}` */
  tier: string
  title: string
  /** before the colours of a style without shares */
  colours: string
  /** before the colours of a style with shares */
  shares: string
  /** `{fonts}` */
  fonts: string
  /** before the pairs that reach 4.5:1, for body text */
  pairs: string
  /** before the pairs from 3:1 to 4.5:1, for headings and large text only */
  large: string
  /** `{fg}`, `{bg}`, `{ratio}` */
  pair: string
  /** `{fg}`, `{bg}`, `{ratio}`: the best button label colour where none reaches 4.5:1 */
  buttons: string
  avoid: string
  preview: string
}

/**
 * The words a style's never list is rendered with at build time (4.5; 8.1, Final check). The
 * lines, shapes, photos and icons labels are the prompt's own (`PromptStrings`).
 */
export interface NeverStrings {
  /** the labels of the other items */
  items: Record<
    'colour' | 'fonts' | 'layout' | 'motion' | 'texture' | 'ornaments' | 'charts',
    string
  >
  /** `{hues}`: the hue families never used for the main colour or the accents */
  hues: string
  /** each hue family's name */
  hue: Record<NeverHue, string>
  /** each flag as something the style never uses */
  flags: Record<NeverFlag, string>
  /** a largest corner of 0: no rounding at all */
  rounded: string
  /** `{pct}`: the largest corner, a share of the shorter side */
  radius: string
}

/** the text pairs checked against AA, foreground first (8.1, DESIGN.md) */
export const PAIRS: [ColourToken, ColourToken][] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['primary', 'bg'],
  ['secondary', 'bg'],
  ['accent', 'bg'],
  ['on-primary', 'primary'],
]

interface ContrastPair {
  scheme: Scheme
  fg: ColourToken
  bg: ColourToken
  /** the two colours, `#RRGGBB` */
  fgHex: string
  bgHex: string
  ratio: number
  pass: boolean
}

/** Every text pair of every scheme the style has, with its contrast against AA. */
function contrastPairs(d: StylePromptData): ContrastPair[] {
  const k = designTokens(d)
  return k.schemes.flatMap((scheme) => {
    const c = k.colour[scheme]!
    return PAIRS.map(([fg, bg]) => {
      const ratio = contrast(c[fg], c[bg])
      return { scheme, fg, bg, fgHex: c[fg], bgHex: c[bg], ratio, pass: ratio >= AA }
    })
  })
}

/** the contrast large text needs (WCAG AA for 24 px, or 18.7 px bold) */
export const LARGE_TEXT = 3

/** a contrast ratio, rounded down so a pair shown at 4.5 really reaches it */
export const ratioText = (r: number) => (Math.floor(r * 10) / 10).toFixed(1)

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))

/** a role's share as words ("about 60 %"), '' without one */
export const shareText = (d: StylePromptData, role: string, c: CheckStrings) => {
  const v = d.area?.[role as PaletteRole]
  return v === undefined ? '' : fill(c.share, { pct: Math.round(v * 100) })
}

/** em with its sign, at most three decimals */
const em = (n: number) => (n > 0 ? '+' : '') + String(+n.toFixed(3))

/** The Type lines of a style's type behaviour: the scale ratio, then one line per tier. */
export function typeLines(d: StylePromptData, c: CheckStrings): string[] {
  const t = d.type
  if (!t) return []
  return [
    fill(c.ratio, { ratio: t.ratio }),
    ...TYPE_TIERS.flatMap((tier) => {
      const v = t[tier]
      return v
        ? [
            `- ${fill(c.tier, { tier: c.tiers[tier], case: c.cases[v.case], tracking: em(v.tracking), leading: v.lineHeight })}`,
          ]
        : []
    }),
  ]
}

/**
 * the families and weights a prompt names: the Latin roles' and those of the CJK `scripts` the
 * prompt names faces for, "Syne 700; Inter 400, 700"
 */
function fontsText(d: StylePromptData, s: PromptStrings, scripts: readonly PromptScript[]): string {
  const faces = (d.fonts.faces ?? []).filter((f) =>
    f.roles.some((r) => !r.includes('-') || scripts.includes(r.split('-')[0] as PromptScript)),
  )
  const sep = s.punct.space ? ', ' : '、'
  return faces.length
    ? faces.map((f) => `${f.family} ${f.weights.join(sep)}`).join(s.punct.space ? '; ' : '；')
    : [d.fonts.heading, d.fonts.body, d.fonts.accent].filter(Boolean).join(sep)
}

/** the style's `never` items, a string or a list of strings (feature-detected) */
function neverItems(d: StylePromptData): string[] {
  const never: unknown = d.never
  if (typeof never === 'string') return never.trim() ? [never.trim()] : []
  return Array.isArray(never)
    ? never.filter((x): x is string => typeof x === 'string' && !!x.trim())
    : []
}

/**
 * The "Before you finish, check" section (8.1, Final check): the colours with their shares, the
 * fonts and weights, the text pairs that pass AA, what to avoid and never do, and a last line to
 * look at a preview where the reader can make one.
 */
export function checkSection(
  d: StylePromptData,
  s: PromptStrings,
  c: CheckStrings,
  o: {
    schemes: readonly Scheme[]
    /** each scheme's name: "Light pages" in a prompt, "Light scheme" in a DESIGN.md */
    names: Record<Scheme, string>
    /** the look-and-fix line; left out where a design guide's review request says it */
    preview: boolean
    /** the CJK scripts the prompt names faces for, whose faces the font line lists too */
    scripts: readonly PromptScript[]
  },
): string[] {
  const { colon, stop, space } = s.punct
  const end = (text: string) => (/[.!?。！？]$/.test(text) ? text : text + stop)
  const k = designTokens(d)
  const colours = o.schemes.map((sc) => {
    const set = d.palette[sc]
    // one colour in two roles is listed once, with the roles' shares added up
    const byHex = new Map<string, { hex: string; share?: number }>()
    for (const r of PALETTE_ROLES.filter((r) => set[r])) {
      const hex = set[r]!
      const share = d.area?.[r as PaletteRole]
      const seen = byHex.get(hex.toUpperCase())
      if (!seen) byHex.set(hex.toUpperCase(), { hex, ...(share === undefined ? {} : { share }) })
      else if (share !== undefined) seen.share = (seen.share ?? 0) + share
    }
    const list = [
      ...[...byHex.values()].map(({ hex, share }) =>
        share === undefined ? hex : `${hex} ${fill(c.share, { pct: Math.round(share * 100) })}`,
      ),
      // the derived colour for text on the main colour, where the palette does not hold it
      ...[k.colour[sc]?.['on-primary']].filter(
        (hex): hex is string =>
          !!hex && !PALETTE_ROLES.some((r) => set[r]?.toUpperCase() === hex.toUpperCase()),
      ),
    ].join(space ? ', ' : '、')
    return `- ${o.names[sc]}${colon}${list}`
  })
  const all = contrastPairs(d).filter((p) => o.schemes.includes(p.scheme))
  const pairLines = (keep: (p: ContrastPair) => boolean) => {
    const seen = new Set<string>()
    return all
      .filter(keep)
      .filter((p) => !seen.has(p.fgHex + p.bgHex) && !!seen.add(p.fgHex + p.bgHex))
      .map((p) => `- ${fill(c.pair, { fg: p.fgHex, bg: p.bgHex, ratio: ratioText(p.ratio) })}`)
  }
  const body = pairLines((p) => p.pass)
  const large = pairLines((p) => !p.pass && p.ratio >= LARGE_TEXT)
  // a button label below AA: the best colour for it, with its ratio, never silence
  const buttons = all
    .filter((p) => p.fg === 'on-primary' && !p.pass)
    .map((p) => fill(c.buttons, { fg: p.fgHex, bg: p.bgHex, ratio: ratioText(p.ratio) }))
  const avoid = [d.avoid, ...neverItems(d)]
    .map((x) => x.trim())
    .filter(Boolean)
    .map(end)
  return [
    `## ${c.title}`,
    d.area && Object.keys(d.area).length ? c.shares : c.colours,
    ...colours,
    fill(c.fonts, { fonts: fontsText(d, s, o.scripts) }),
    ...(body.length ? [c.pairs, ...body] : []),
    ...(large.length ? [c.large, ...large] : []),
    ...[...new Set(buttons)],
    ...(avoid.length ? [`${c.avoid}${colon}${avoid.join(space)}`] : []),
    ...(o.preview ? [c.preview] : []),
    '',
  ]
}
