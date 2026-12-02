// SPDX-License-Identifier: Apache-2.0
/**
 * A style's design tokens (docs/spec/stylepick.md 8.2, Style bundles): the colour, type,
 * space, shape and depth values its DESIGN.md states (8.1, DESIGN.md), derived from the
 * style's prompt data by the same rules, as one record, as CSS custom properties and as a
 * W3C Design Tokens (DTCG) file. Pure: no artboard, no DOM.
 */
import { contrast, luminance } from '../core/color'
import { RADIUS_ROLES, type RadiusRole } from '../items/types'
import type { PromptDesign, StylePromptData } from '../prompt/style-prompt'

export type Scheme = 'light' | 'dark'

/** the colour tokens, without `--color-` */
export const COLOUR_TOKENS = [
  'bg',
  'surface',
  'text',
  'text-muted',
  'primary',
  'secondary',
  'accent',
  'border',
  'on-primary',
] as const
export type ColourToken = (typeof COLOUR_TOKENS)[number]

/** each colour token and the palette role it takes its colour from */
const TOKEN_ROLE: [ColourToken, string][] = [
  ['bg', 'ground'],
  ['surface', 'surface'],
  ['text', 'text'],
  ['text-muted', 'muted'],
  ['primary', 'primary'],
  ['secondary', 'accent'],
  ['accent', 'accent2'],
  ['border', 'line'],
]
const ROLE_TOKEN: Record<string, ColourToken> = Object.fromEntries(
  TOKEN_ROLE.map(([token, role]) => [role, token]),
)
/** the contrast a text pair needs (AA) */
export const AA = 4.5
/** the type scale's ratio per density (dense 1.2, medium 1.25, airy 1.333) */
const RATIO: Record<PromptDesign['density'], number> = { dense: 1.2, medium: 1.25, sparse: 1.333 }
/** each level's step on the scale from a 16 px body */
export const LEVELS = [
  ['display', 5],
  ['h1', 4],
  ['h2', 3],
  ['h3', 2],
  ['h4', 1],
  ['body', 0],
  ['small', -1],
  ['caption', -2],
] as const
export type TextLevel = (typeof LEVELS)[number][0]
const SPACE = [4, 8, 12, 16, 24, 32, 48, 64, 96]
const WHITE = '#FFFFFF'
const FALLBACK: PromptDesign = {
  density: 'medium',
  weights: { heading: 700, body: 400 },
  shape: { radius: 0 },
}

/** The style's own design facts, or the plain fallback for data without them. */
export const factsOf = (d: StylePromptData): PromptDesign => d.design ?? FALLBACK

/** a px length, `0` bare */
export const px = (n: number) => (n === 0 ? '0' : `${n}px`)

/** a palette role as a CSS colour: its token, mixed with transparency below full alpha */
function roleColour(role: string, alpha = 1): string {
  const token = `var(--color-${ROLE_TOKEN[role] ?? 'text'})`
  return alpha >= 1
    ? token
    : `color-mix(in srgb, ${token} ${Math.round(alpha * 100)}%, transparent)`
}

/** the scheme's colour tokens, with on-primary: white or the dark text, whichever reaches 4.5:1 */
function schemeColours(d: StylePromptData, scheme: Scheme): Record<ColourToken, string> {
  const set = d.palette[scheme]
  const out = Object.fromEntries(
    TOKEN_ROLE.map(([token, role]) => [token, set[role] ?? set.text!]),
  ) as Record<ColourToken, string>
  const darkText = [d.palette.light.text!, d.palette.dark.ground!].reduce((a, b) =>
    luminance(b) < luminance(a) ? b : a,
  )
  const primary = out.primary
  const white = contrast(WHITE, primary)
  const dark = contrast(darkText, primary)
  out['on-primary'] = white >= AA || white >= dark ? WHITE : darkText
  return out
}

/** Everything a style's DESIGN.md states as a token. */
export interface DesignTokens {
  id: string
  name: string
  /** the schemes, the leading one first; one for a style that is only light or only dark */
  schemes: Scheme[]
  /** `#RRGGBB` per scheme and token */
  colour: Partial<Record<Scheme, Record<ColourToken, string>>>
  /** each family's CSS stack as a list: the family, then its generic fallback */
  font: { heading: string[]; body: string[]; accent?: string[] }
  /** the type scale's ratio */
  ratio: number
  /** px */
  text: Record<TextLevel, number>
  weight: { heading: number; body: number; bold: number }
  leading: { heading: number; body: number; cjk: number }
  /** px, `--space-1` first */
  space: number[]
  /** px; `full` is 9999 for a rounded style, 0 for a square one */
  radius: { sm: number; md: number; lg: number; full: number }
  /** px per kind of element the shape's `radii` names (4.2, Per-element radius) */
  radii: Partial<Record<RadiusRole, number>>
  /** CSS shorthands; their colours are `var(--color-*)` of the scheme in use */
  border: string
  rule: string
  shadow: [string, string]
}

/** A style's design tokens, by the rules of its DESIGN.md (8.1). */
export function designTokens(d: StylePromptData): DesignTokens {
  const g = factsOf(d)

  // colour: each scheme, the leading one first
  const other: Scheme = d.lead === 'dark' ? 'light' : 'dark'
  const schemes: Scheme[] = d.only ? [d.lead] : [d.lead, other]
  const colour = Object.fromEntries(schemes.map((sc) => [sc, schemeColours(d, sc)]))

  // type: families, the scale from the density's ratio, weights, line heights
  // the style's own type behaviour where it has one (8.1, Prompt fields), else by density
  const ratio = d.type?.ratio ?? RATIO[g.density]
  const size = (step: number) => Math.round(16 * ratio ** step)
  const text = Object.fromEntries(LEVELS.map(([level, step]) => [level, size(step)])) as Record<
    TextLevel,
    number
  >
  const families = (d.fonts.faces ?? []).filter((f) => f.roles.some((r) => !r.includes('-')))
  const familyOf = (role: string) => families.find((f) => f.roles.includes(role as 'heading'))
  const stack = (role: string) => {
    const f = familyOf(role)
    return f ? [f.family, f.generic] : ['sans-serif']
  }
  const leading = {
    heading: d.type?.heading?.lineHeight ?? { dense: 1.1, medium: 1.15, sparse: 1.2 }[g.density],
    body: d.type?.body?.lineHeight ?? { dense: 1.5, medium: 1.55, sparse: 1.6 }[g.density],
    cjk: 1.7,
  }

  // space, shape and depth from the style's shape and lines
  const shape = g.shape
  const md =
    shape.radius === 0
      ? 0
      : shape.pill || shape.radius >= 0.5
        ? 20
        : Math.min(32, Math.max(1, Math.round(shape.radius * 160)))
  const radius = {
    sm: md && Math.max(1, Math.round(md / 2)),
    md,
    lg: md && Math.min(48, Math.round(md * 1.5)),
    full: md ? 9999 : 0,
  }
  // a role's own corner: a pill at 0.5, else as `md` from the fraction
  const roleRadius = (f: number) =>
    f === 0 ? 0 : f >= 0.5 ? 9999 : Math.min(32, Math.max(1, Math.round(f * 160)))
  const radii = Object.fromEntries(
    RADIUS_ROLES.filter((r) => shape.radii?.[r] !== undefined).map((r) => [
      r,
      roleRadius(shape.radii![r]!),
    ]),
  ) as DesignTokens['radii']
  const border = shape.outline
    ? `${Math.max(1, Math.round(shape.outline.width))}px ${shape.outline.style ?? 'solid'} ${roleColour(shape.outline.role, shape.outline.alpha)}`
    : 'none'
  const sh = shape.shadow
  const shadow = (k: number) =>
    sh
      ? `${sh.inner ? 'inset ' : ''}${[sh.x, sh.y, sh.blur].map((n) => px(Math.round(n * k))).join(' ')} ${roleColour(sh.role, sh.alpha)}`
      : shape.glow
        ? `0 0 ${px(Math.round(shape.glow.size * k))} ${roleColour(shape.glow.role)}`
        : 'none'
  const lines = d.lines
  const ruleWidth = lines.compound
    ? Math.max(3, Math.round(lines.px))
    : Math.max(1, Math.round(lines.px))

  return {
    id: d.id,
    name: d.name,
    schemes,
    colour,
    font: {
      heading: stack('heading'),
      body: stack('body'),
      ...(d.fonts.accent ? { accent: stack('accent') } : {}),
    },
    ratio,
    text,
    weight: {
      heading: g.weights.heading,
      body: g.weights.body,
      bold: g.weights.bold ?? g.weights.body,
    },
    leading,
    space: [...SPACE],
    radius,
    radii,
    border,
    rule: `${ruleWidth}px ${lines.compound ? 'double' : (lines.dash ?? 'solid')} var(--color-border)`,
    // a hard shadow grows by half for dialogs, a soft one doubles
    shadow: [shadow(1), shadow(sh && sh.blur === 0 ? 1.5 : 2)],
  }
}

/** a font stack as CSS: every family quoted, the generic last */
const fontStack = (list: readonly string[]) =>
  list.map((f, i) => (i < list.length - 1 ? `'${f}'` : f)).join(', ')

/** The colour declarations of one scheme, in token order. */
export const colourCss = (
  c: Record<ColourToken, string>,
  tokens: readonly ColourToken[] = COLOUR_TOKENS,
) => tokens.map((tk) => `--color-${tk}: ${c[tk]};`)

/** The type declarations: families, sizes, weights and line heights. */
export const typeCss = (t: DesignTokens) => [
  `--font-heading: ${fontStack(t.font.heading)};`,
  `--font-body: ${fontStack(t.font.body)};`,
  ...(t.font.accent ? [`--font-accent: ${fontStack(t.font.accent)};`] : []),
  ...LEVELS.map(([level]) => `--text-${level}: ${t.text[level]}px;`),
  `--weight-heading: ${t.weight.heading};`,
  `--weight-body: ${t.weight.body};`,
  `--weight-bold: ${t.weight.bold};`,
  `--leading-heading: ${t.leading.heading};`,
  `--leading-body: ${t.leading.body};`,
  `--leading-cjk: ${t.leading.cjk};`,
]

/** The space, shape and depth declarations. */
export const shapeCss = (t: DesignTokens) => [
  ...t.space.map((n, i) => `--space-${i + 1}: ${n}px;`),
  `--radius-sm: ${px(t.radius.sm)};`,
  `--radius-md: ${px(t.radius.md)};`,
  `--radius-lg: ${px(t.radius.lg)};`,
  `--radius-full: ${px(t.radius.full)};`,
  ...RADIUS_ROLES.filter((r) => t.radii[r] !== undefined).map(
    (r) => `--radius-${r}: ${px(t.radii[r]!)};`,
  ),
  `--border: ${t.border};`,
  `--rule: ${t.rule};`,
  `--shadow-1: ${t.shadow[0]};`,
  `--shadow-2: ${t.shadow[1]};`,
]

/**
 * The tokens as one stylesheet: every token on `:root` in the leading scheme, and the other
 * scheme's colours under `prefers-color-scheme`.
 */
export function tokensCss(t: DesignTokens): string {
  const [lead, other] = t.schemes
  const indent = (lines: string[], pad: string) => lines.map((l) => pad + l)
  return [
    `/* ${t.name} (${t.id}): GladOffice style tokens, generated from the style data */`,
    ':root {',
    ...indent(colourCss(t.colour[lead!]!), '  '),
    ...indent(typeCss(t), '  '),
    ...indent(shapeCss(t), '  '),
    '}',
    ...(other
      ? [
          `@media (prefers-color-scheme: ${other}) {`,
          '  :root {',
          ...indent(colourCss(t.colour[other]!), '    '),
          '  }',
          '}',
        ]
      : []),
    '',
  ].join('\n')
}

type DtcgToken = { $type: string; $value: unknown }
const dimension = (n: number): DtcgToken => ({
  $type: 'dimension',
  $value: { value: n, unit: 'px' },
})
const round4 = (n: number) => Math.round(n * 10000) / 10000

/** a `#RRGGBB` colour as a DTCG colour value */
function dtcgColour(hex: string): DtcgToken {
  const n = parseInt(hex.slice(1), 16)
  const components = [n >> 16, (n >> 8) & 255, n & 255].map((c) => round4(c / 255))
  return { $type: 'color', $value: { colorSpace: 'srgb', components, hex: hex.toLowerCase() } }
}

/**
 * The tokens as a W3C Design Tokens (DTCG, 2025.10) file: colours, dimensions, font families,
 * weights and line heights as typed tokens; the border, rule and shadow CSS shorthands, whose
 * colours change with the scheme, under `$extensions`.
 */
export function tokensJson(t: DesignTokens): Record<string, unknown> {
  const map = <K extends string, V>(keys: readonly K[], f: (k: K) => V) =>
    Object.fromEntries(keys.map((k) => [k, f(k)])) as Record<K, V>
  const fontKeys = (['heading', 'body', 'accent'] as const).filter((k) => t.font[k])
  return {
    $description: `${t.name}: GladOffice style tokens, generated from the style data`,
    $extensions: {
      'com.gladoffice.style': {
        id: t.id,
        name: t.name,
        schemes: t.schemes,
        ratio: t.ratio,
        css: {
          border: t.border,
          rule: t.rule,
          'shadow-1': t.shadow[0],
          'shadow-2': t.shadow[1],
        },
      },
    },
    color: map(t.schemes, (sc) => map(COLOUR_TOKENS, (tk) => dtcgColour(t.colour[sc]![tk]))),
    font: {
      family: map(fontKeys, (k) => ({ $type: 'fontFamily', $value: t.font[k] })),
      size: map(
        LEVELS.map(([level]) => level),
        (level) => dimension(t.text[level]),
      ),
      weight: map(['heading', 'body', 'bold'] as const, (k) => ({
        $type: 'fontWeight',
        $value: t.weight[k],
      })),
      leading: map(['heading', 'body', 'cjk'] as const, (k) => ({
        $type: 'number',
        $value: t.leading[k],
      })),
    },
    space: Object.fromEntries(t.space.map((n, i) => [String(i + 1), dimension(n)])),
    radius: {
      ...map(['sm', 'md', 'lg', 'full'] as const, (k) => dimension(t.radius[k])),
      ...Object.fromEntries(Object.entries(t.radii).map(([r, n]) => [r, dimension(n!)])),
    },
  }
}
