// SPDX-License-Identifier: Apache-2.0
/**
 * Reading a DESIGN.md (docs/spec/stylepick.md 8.1, Importing a DESIGN.md as a theme): the
 * tokens a project's design-system file names, by rules. Only tokens are read: the text is
 * data, never instructions, and nothing it names (an `@import`, a URL, a font file) is
 * fetched. Sources, first match winning per token: CSS custom properties, then YAML front
 * matter and fenced YAML or JSON token maps, then Markdown tables and `name: value` lines.
 */
import { oklchToHex, rgbToHex } from '../core/color'
import { RADIUS_ROLES, type RadiusRole } from '../items/types'

export type DesignMdColour =
  'bg' | 'surface' | 'text' | 'textMuted' | 'primary' | 'secondary' | 'accent' | 'border'
/** `#RRGGBB` per role */
export type DesignMdColours = Record<DesignMdColour, string>
export type DesignMdLevel = 'display' | 'h1' | 'h2' | 'h3' | 'h4' | 'body' | 'small'

export interface DesignMdTheme {
  /** the first heading, without " — design system" */
  name?: string
  light?: Partial<DesignMdColours>
  dark?: Partial<DesignMdColours>
  /** the first family of each stack */
  fonts: { heading?: string; body?: string; mono?: string }
  /** font weights, when the file names them */
  weights?: { heading?: number; body?: number }
  /** px */
  scale?: Partial<Record<DesignMdLevel, number>>
  /** px; 9999 is "full" */
  radius?: { sm?: number; md?: number; lg?: number }
  /** px per kind of element (`--radius-card`, `--radius-button`…); 9999 is "full" */
  radii?: Partial<Record<RadiusRole, number>>
  border?: { width: number; colour?: string }
  /** whether the system draws shadows at all */
  shadow?: boolean
  /** what was read, for the result line: colours, dark colours, fonts, type scale, corners, border, shadows */
  found: string[]
}

export class DesignMdError extends Error {
  constructor(readonly code: 'no-tokens') {
    super('This DESIGN.md names no colour tokens.')
    this.name = 'DesignMdError'
  }
}

type Scheme = 'base' | 'light' | 'dark'
interface Token {
  /** the token's name, normalised to words */
  words: string[]
  value: string
  scheme: Scheme
}

// ── names

/** words that only say "this is a colour" or "the default one" */
const FILLER = new Set([
  'color',
  'colors',
  'colour',
  'colours',
  'clr',
  'default',
  'main',
  'theme',
  'sys',
  'token',
  'tokens',
  'palette',
  'value',
])

/** a token name as lower-case words: `--color-textMuted` → color, text, muted */
function words(name: string): string[] {
  return name
    .replace(/[`*"']/g, '')
    .replace(/^-+/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

const COLOUR_NAMES: [DesignMdColour, string[]][] = [
  [
    'bg',
    ['bg', 'background', 'canvas', 'ground', 'base', 'page', 'bg primary', 'background primary'],
  ],
  ['surface', ['surface', 'card', 'panel']],
  [
    'text',
    [
      'text',
      'foreground',
      'fg',
      'ink',
      'on background',
      'on surface',
      'text primary',
      'body text',
      'text body',
    ],
  ],
  [
    'textMuted',
    [
      'muted',
      'subtle',
      'text muted',
      'muted text',
      'text subtle',
      'secondary text',
      'text secondary',
      'muted foreground',
      'fg muted',
      'ink muted',
    ],
  ],
  ['primary', ['primary', 'brand']],
  ['secondary', ['secondary']],
  ['accent', ['accent']],
  ['border', ['border', 'outline', 'divider']],
]
const COLOUR_OF = new Map(COLOUR_NAMES.flatMap(([role, names]) => names.map((n) => [n, role])))

/** the colour role a token names, by its words without the filler */
function colourRole(w: string[]): DesignMdColour | undefined {
  return COLOUR_OF.get(w.filter((x) => !FILLER.has(x)).join(' '))
}

const LEVELS = new Set<DesignMdLevel>(['display', 'h1', 'h2', 'h3', 'h4', 'body', 'small'])
const SIZE_FILLER = new Set(['text', 'font', 'size', 'fontsize', 'type', 'scale', 'typography'])
const FONT_WORDS = new Set(['font', 'fonts', 'family', 'typeface', 'typography', 'fontfamily'])

function sizeLevel(w: string[]): DesignMdLevel | undefined {
  const rest = w.filter((x) => !SIZE_FILLER.has(x))
  return rest.length === 1 && LEVELS.has(rest[0] as DesignMdLevel)
    ? (rest[0] as DesignMdLevel)
    : undefined
}

function fontRole(w: string[]): 'heading' | 'body' | 'mono' | undefined {
  if (!w.some((x) => FONT_WORDS.has(x))) return undefined
  if (
    w.some((x) =>
      ['size', 'weight', 'leading', 'line', 'height', 'spacing', 'tracking'].includes(x),
    )
  )
    return undefined
  const rest = w.filter((x) => !FONT_WORDS.has(x) && !FILLER.has(x))
  if (rest.some((x) => ['mono', 'code', 'monospace'].includes(x))) return 'mono'
  if (rest.some((x) => ['heading', 'headings', 'display', 'headline', 'title', 'h1'].includes(x)))
    return 'heading'
  if (rest.length === 0 || rest.some((x) => ['body', 'sans', 'text', 'base', 'ui'].includes(x)))
    return 'body'
  return undefined
}

// ── values

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const upper = (hex: string) => hex.toUpperCase()

/** a number or a percentage of `full` */
function amount(text: string, full: number): number {
  const n = parseFloat(text)
  return text.trim().endsWith('%') ? (n / 100) * full : n
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return rgbToHex([f(0), f(8), f(4)])
}

/** A colour as `#RRGGBB`: hex, rgb(), hsl() or oklch(); anything else is undefined. */
export function colourHex(value: string): string | undefined {
  const v = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1]
  if (hex) {
    if (hex.length === 3 || hex.length === 4)
      return upper('#' + [...hex.slice(0, 3)].map((c) => c + c).join(''))
    if (hex.length === 6 || hex.length === 8) return upper('#' + hex.slice(0, 6))
    return undefined
  }
  const fn = /^(rgba?|hsla?|oklch)\(([^)]*)\)$/.exec(v)
  if (!fn) return undefined
  const parts = fn[2]!
    .replace(/\/.*$/, '')
    .split(/[\s,]+/)
    .filter(Boolean)
  if (parts.length < 3 || parts.slice(0, 3).some((p) => !Number.isFinite(parseFloat(p))))
    return undefined
  const [a, b, c] = parts as [string, string, string]
  if (fn[1]!.startsWith('rgb'))
    return upper(
      rgbToHex([a, b, c].map((p) => clamp01(amount(p, 255) / 255)) as [number, number, number]),
    )
  if (fn[1]!.startsWith('hsl'))
    return upper(
      hslToHex(((parseFloat(a) % 360) + 360) % 360, clamp01(amount(b, 1)), clamp01(amount(c, 1))),
    )
  const l = a.endsWith('%') ? parseFloat(a) / 100 : parseFloat(a)
  const ch = b.endsWith('%') ? (parseFloat(b) / 100) * 0.4 : parseFloat(b)
  return upper(oklchToHex([clamp01(l), Math.max(0, ch), parseFloat(c)]))
}

/** A length in px (rem and em at 16 px); 50% is a full round. */
function lengthPx(value: string): number | undefined {
  const m = /^(-?[\d.]+)\s*(px|rem|em|%)?$/.exec(value.trim().toLowerCase())
  if (!m) return undefined
  const n = parseFloat(m[1]!)
  if (!Number.isFinite(n)) return undefined
  if (m[2] === '%') return n >= 50 ? 9999 : undefined
  return m[2] === 'rem' || m[2] === 'em' ? n * 16 : n
}

/** the first family of a font stack, unquoted; a bare generic family is none */
function firstFamily(value: string): string | undefined {
  const first = value
    .split(',')[0]!
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
  if (
    !first ||
    /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-\w+|inherit|initial)$/i.test(first)
  )
    return undefined
  if (/[(){};<>]|url/i.test(first)) return undefined
  return first
}

// ── sources

/** which scheme a CSS block prelude or a key path is about */
function schemeOf(text: string): Scheme {
  const t = text.toLowerCase()
  if (/prefers-color-scheme\s*:\s*dark|\.dark\b|data-theme\s*=\s*["']?dark|\bdark\b/.test(t))
    return 'dark'
  if (/prefers-color-scheme\s*:\s*light|\.light\b|data-theme\s*=\s*["']?light|\blight\b/.test(t))
    return 'light'
  return 'base'
}

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)[^\n]*\n([\s\S]*?)^\1\2\s*$/gm

interface Parts {
  fenced: { lang: string; body: string }[]
  /** the text without its fenced blocks and front matter */
  prose: string
  front?: string
}

function split(text: string): Parts {
  let rest = text.replace(/\r\n?/g, '\n')
  let front: string | undefined
  const fm = /^---\n([\s\S]*?)\n---\s*(\n|$)/.exec(rest)
  if (fm) {
    front = fm[1]
    rest = rest.slice(fm[0].length)
  }
  const fenced: Parts['fenced'] = []
  const prose = rest.replace(FENCE, (_all, _indent, _fence, lang: string, body: string) => {
    fenced.push({ lang: lang.toLowerCase(), body })
    return '\n'
  })
  return { fenced, prose, ...(front !== undefined ? { front } : {}) }
}

/** `--name: value` declarations, with the scheme of the blocks around them */
function cssTokens(css: string): Token[] {
  const out: Token[] = []
  const stack: Scheme[] = []
  let prelude = ''
  let i = 0
  // comments never hold tokens
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '{') {
      const inner = schemeOf(prelude)
      stack.push(inner !== 'base' ? inner : (stack.at(-1) ?? 'base'))
      prelude = ''
      i++
      continue
    }
    if (ch === '}') {
      stack.pop()
      prelude = ''
      i++
      continue
    }
    if (ch === ';') {
      prelude = ''
      i++
      continue
    }
    const decl = /^--([\w-]+)\s*:\s*([^;{}\n]+)/.exec(text.slice(i))
    if (decl && /(^|[\s;{(`])$/.test(prelude.slice(-1) || ' ')) {
      out.push({ words: words(decl[1]!), value: decl[2]!.trim(), scheme: stack.at(-1) ?? 'base' })
      i += decl[0].length
      prelude = ''
      continue
    }
    prelude += ch
    i++
  }
  return out
}

/** a small reader for the simple YAML maps a DESIGN.md front matter holds: nested keys joined */
function yamlTokens(yaml: string): Token[] {
  const out: Token[] = []
  const path: { indent: number; key: string }[] = []
  for (const raw of yaml.split('\n')) {
    if (!raw.trim() || /^\s*#/.test(raw) || /^\s*-\s/.test(raw)) continue
    const m = /^(\s*)(["']?)([^:"']+)\2\s*:\s*(.*)$/.exec(raw)
    if (!m) continue
    const indent = m[1]!.length
    while (path.length && path.at(-1)!.indent >= indent) path.pop()
    const value = m[4]!
      .replace(/\s+#.*$/, '')
      .trim()
      .replace(/^["']|["']$/g, '')
    if (!value) {
      path.push({ indent, key: m[3]!.trim() })
      continue
    }
    const keys = [...path.map((p) => p.key), m[3]!.trim()]
    out.push(keyToken(keys, value))
  }
  return out
}

/** a JSON token map's string and number leaves, nested keys joined */
function jsonTokens(json: string): Token[] {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return []
  }
  const out: Token[] = []
  const walk = (v: unknown, keys: string[]) => {
    if (typeof v === 'string' || typeof v === 'number') out.push(keyToken(keys, String(v)))
    else if (v && typeof v === 'object' && !Array.isArray(v))
      for (const [k, x] of Object.entries(v))
        walk(x, k === '$value' || k === 'value' ? keys : [...keys, k])
  }
  walk(data, [])
  return out
}

/** a token from a key path: a `dark` or `light` key sets its scheme and is left out */
function keyToken(keys: string[], value: string): Token {
  const w = keys.flatMap(words)
  const scheme: Scheme = w.includes('dark') ? 'dark' : w.includes('light') ? 'light' : 'base'
  return { words: w.filter((x) => x !== 'dark' && x !== 'light' && x !== 'mode'), value, scheme }
}

/** Markdown table rows and `name: value` or `name | value` lines, under light or dark headings */
function proseTokens(prose: string): Token[] {
  const out: Token[] = []
  let scheme: Scheme = 'base'
  for (const line of prose.split('\n')) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      scheme = schemeOf(heading[1]!)
      continue
    }
    const cells = line.includes('|')
      ? line
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
      : undefined
    if (cells && cells.length >= 2) {
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue
      const value = cells.slice(1).find((c) => valueText(c) !== undefined)
      if (value) out.push({ words: words(cells[0]!), value: valueText(value)!, scheme })
      continue
    }
    const pair = /^\s*(?:[-*+]\s+)?([`*]*[\w .-]+?[`*]*)\s*[:=]\s*(.+)$/.exec(line)
    if (pair) {
      const value = valueText(pair[2]!)
      if (value) out.push({ words: words(pair[1]!), value, scheme })
    }
  }
  return out
}

/** the token value at the start of a cell or after a colon: a colour, a length or a family */
function valueText(text: string): string | undefined {
  const t = text.replace(/`/g, '').trim()
  const colour = /^(#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch)\([^)]*\))/i.exec(t)?.[1]
  if (colour) return colour
  const length = /^(-?[\d.]+\s*(?:px|rem|em|%)?)(?=\s|$|[,;(])/i.exec(t)?.[1]
  if (length) return length
  return /^["']?[A-Za-z][\w ]*["']?(,|$)/.test(t) ? t : undefined
}

// ── the theme

/** Reads a DESIGN.md's tokens; a text with no colour token throws `DesignMdError('no-tokens')`. */
export function parseDesignMd(text: string): DesignMdTheme {
  const parts = split(text)
  const css = parts.fenced.filter((f) => !/^(ya?ml|json|jsonc)$/.test(f.lang))
  const tiers: Token[][] = [
    [...css.flatMap((f) => cssTokens(f.body)), ...cssTokens(parts.prose)],
    [
      ...(parts.front !== undefined ? yamlTokens(parts.front) : []),
      ...parts.fenced.flatMap((f) =>
        /^ya?ml$/.test(f.lang)
          ? yamlTokens(f.body)
          : /^jsonc?$/.test(f.lang)
            ? jsonTokens(f.body)
            : [],
      ),
    ],
    proseTokens(parts.prose),
  ]
  // var() is followed within its tier, the scheme's own value first
  const resolve = (tier: Token[], value: string, scheme: Scheme): string => {
    let v = value
    for (let step = 0; step < 8; step++) {
      const ref = /^var\(\s*--([\w-]+)\s*(?:,\s*([^)]*))?\)$/.exec(v.trim())
      if (!ref) return v
      const name = words(ref[1]!).join(' ')
      const hit =
        tier.find((t) => t.scheme === scheme && t.words.join(' ') === name) ??
        tier.find((t) => t.scheme === 'base' && t.words.join(' ') === name)
      if (!hit) return ref[2]?.trim() ?? v
      v = hit.value
    }
    return v
  }

  // a file whose light set sits in its own block leads with the dark one in `:root`
  const leadsDark =
    tiers[0]!.some((t) => t.scheme === 'light') && !tiers[0]!.some((t) => t.scheme === 'dark')
  const sides: Record<'light' | 'dark', Partial<DesignMdColours>> = { light: {}, dark: {} }
  const fonts: DesignMdTheme['fonts'] = {}
  const weights: NonNullable<DesignMdTheme['weights']> = {}
  const scale: NonNullable<DesignMdTheme['scale']> = {}
  const radius: NonNullable<DesignMdTheme['radius']> = {}
  const radii: NonNullable<DesignMdTheme['radii']> = {}
  let border: DesignMdTheme['border']
  let shadow: boolean | undefined
  for (const [n, tier] of tiers.entries()) {
    for (const token of tier) {
      const side: 'light' | 'dark' =
        token.scheme === 'dark' || (token.scheme === 'base' && n === 0 && leadsDark)
          ? 'dark'
          : 'light'
      const value = resolve(tier, token.value, token.scheme)
      const w = token.words
      const role = colourRole(w)
      const hex = role && colourHex(value)
      if (role && hex) {
        sides[side][role] ??= hex
        continue
      }
      const font = fontRole(w)
      if (font) {
        const family = firstFamily(value)
        if (family) fonts[font] ??= family
        continue
      }
      if (w.includes('weight')) {
        const weight = parseInt(value, 10)
        const r = w.some((x) => ['heading', 'headings', 'display'].includes(x))
          ? 'heading'
          : w.includes('body')
            ? 'body'
            : undefined
        if (r && weight >= 100 && weight <= 900) weights[r] ??= weight
        continue
      }
      const level = sizeLevel(w)
      if (level) {
        const px = lengthPx(value)
        if (px !== undefined && px > 0) scale[level] ??= px
        continue
      }
      if (w.some((x) => ['radius', 'rounded', 'corner', 'corners'].includes(x))) {
        const px = lengthPx(value)
        // a kind of element's own corner (a GladOffice DESIGN.md's `--radius-button`)
        const role = RADIUS_ROLES.find((r) => w.includes(r) || w.includes(`${r}s`))
        if (role) {
          if (px !== undefined) radii[role] ??= px >= 9999 ? 9999 : px
          continue
        }
        const size = w.find((x) =>
          ['sm', 'small', 'md', 'medium', 'lg', 'large', 'full', 'none'].includes(x),
        )
        const key =
          size === 'sm' || size === 'small'
            ? 'sm'
            : size === 'lg' || size === 'large'
              ? 'lg'
              : size === 'full' || size === 'none'
                ? undefined
                : 'md'
        if (px !== undefined && key) radius[key] ??= px >= 9999 ? 9999 : px
        continue
      }
      if (w[0] === 'border' && (w.length === 1 || (w.length === 2 && w[1] === 'width'))) {
        if (border) continue
        if (/^none\b/i.test(value.trim())) border = { width: 0 }
        else {
          const width = /(-?[\d.]+)px/.exec(value)?.[1]
          const colour = value
            .split(/\s+/)
            .map((p) => colourHex(resolve(tier, p, token.scheme)))
            .find(Boolean)
          if (width !== undefined)
            border = { width: parseFloat(width), ...(colour ? { colour } : {}) }
        }
        continue
      }
      // any shadow token other than none: the system draws shadows
      if (w.some((x) => x === 'shadow' || x === 'shadows' || x === 'elevation'))
        shadow = !!shadow || !/^none$/i.test(value.trim())
    }
  }
  const has = (o: object) => Object.keys(o).length > 0
  if (!has(sides.light) && !has(sides.dark)) throw new DesignMdError('no-tokens')
  const name = /^#\s+(.+?)\s*$/m
    .exec(parts.prose)?.[1]
    ?.replace(/\s*[—–-]\s*design system\s*$/i, '')
    .replace(/\s+design system$/i, '')
    .trim()
  const found = [
    ...(has(sides.light) ? ['colours'] : []),
    ...(has(sides.dark) ? ['dark colours'] : []),
    ...(has(fonts) ? ['fonts'] : []),
    ...(has(scale) ? ['type scale'] : []),
    ...(has(radius) || has(radii) ? ['corners'] : []),
    ...(border ? ['border'] : []),
    ...(shadow !== undefined ? ['shadows'] : []),
  ]
  return {
    ...(name ? { name } : {}),
    ...(has(sides.light) ? { light: sides.light } : {}),
    ...(has(sides.dark) ? { dark: sides.dark } : {}),
    fonts,
    ...(has(weights) ? { weights } : {}),
    ...(has(scale) ? { scale } : {}),
    ...(has(radius) ? { radius } : {}),
    ...(has(radii) ? { radii } : {}),
    ...(border ? { border } : {}),
    ...(shadow !== undefined ? { shadow } : {}),
    found,
  }
}
