// SPDX-License-Identifier: Apache-2.0
/**
 * A style's prompt for an AI that makes something in the style (docs/spec/stylepick.md 8.1): a
 * reference, never a rigid spec. Composed from one style's prompt data in one language.
 */

export type PromptPurpose = 'template' | 'user' | 'ai'
export type PromptKind = 'deck' | 'poster' | 'site' | 'doc' | 'social' | 'card'

export interface PromptLines {
  name: string
  /** a divider's width, px at a 1000 px wide page */
  px: number
  compound?: 'dbl' | 'thickThin' | 'thinThick' | 'tri'
  dash?: 'dashed' | 'dotted' | 'dash-dot'
}

export interface PromptShapes {
  name: string
  /** corner radius as a fraction of the short side, or a picture mask */
  corners: number | 'mask'
  shadow: boolean
  glow: boolean
  outlined: boolean
}

export interface PromptLayout {
  id: string
  name: string
  how: string
}

/** where a prompt tells the AI to load the style's fonts from (8.1, Fonts) */
export type FontSource = 'gladoffice' | 'google' | 'download'
/** the scripts whose faces a prompt can name besides the Latin ones */
export type PromptScript = 'zh' | 'ja' | 'ko'
export type PromptFontRole =
  'heading' | 'body' | 'accent' | `${PromptScript}-heading` | `${PromptScript}-body`

/** One family a prompt names, with every role it plays (8.1, Fonts). */
export interface PromptFont {
  /** the family name, the same on the font site, in its font.css and on Google Fonts */
  family: string
  /** its folder on the font site: `<slug>/font.css`, `<slug>/<slug>-<face>.zip` */
  slug: string
  roles: PromptFontRole[]
  /** the weights its roles use */
  weights: number[]
  /**
   * the faces those weights need, by name (`400`, `100-900`, `400-italic`): one zip each on
   * the font site, holding a `font-<face>.css`
   */
  downloads: string[]
  /** the generic family to fall back to */
  generic: 'serif' | 'sans-serif' | 'monospace' | 'cursive'
  /** the weights Google Fonts serves; absent for a family not on Google Fonts */
  google?: number[]
}

/** Everything a style prompt says about one style, in one language (static data). */
export interface StylePromptData {
  id: string
  name: string
  summary: string
  look: string
  accent: string
  avoid: string
  /** the English image prompt template, `{subject}` where the subject goes */
  image: string
  voice: string
  /** which set leads: a dark-led style shows its dark set first */
  lead: 'light' | 'dark'
  /** a style that is always light or always dark (luminance ±2) shows only that set */
  only: boolean
  palette: Record<'light' | 'dark', Record<string, string>>
  fonts: {
    heading: string
    body: string
    accent?: string
    cjk: string
    /** every family above as a font to load (8.1, Fonts) */
    faces?: PromptFont[]
  }
  lines: PromptLines
  shapes: PromptShapes
  photos: string
  icons: { name: string; library: 'Lucide' | 'Phosphor'; weight: string }
  density: { name: string; summary: string }
  /** two to four layouts to vary between, the style's favourite first */
  layouts: PromptLayout[]
}

export interface PromptStrings {
  /** the language's punctuation: zh and ja use full-width marks and no spaces */
  punct: { colon: string; stop: string; space: string; open: string; close: string }
  /** headings in the order the prompt uses them */
  look: string
  palette: string
  type: string
  detail: string
  composition: string
  pictures: string
  avoid: string
  accentOnly: string
  forKind: (name: string, kind: PromptKind) => string
  forUser: (name: string) => string
  forAi: (name: string) => string
  roles: Record<string, string>
  lightSet: string
  darkSet: string
  voiceLabel: string
  heading: string
  body: string
  accentFace: string
  cjk: string
  lines: string
  shapes: string
  photos: string
  icons: string
  density: string
  lineDetail: (l: PromptLines) => string
  shapeDetail: (s: PromptShapes) => string
  vary: string
  plan: Record<PromptKind, (layouts: string[]) => string>
  subject: string
  reference: string
  answerIn?: string
  /**
   * The example links a user prompt may end with (8.1): a heading, a line on how to use them
   * (an AI without web access skips them), and labels for a live web page, a style picture
   * and a template preview. A language without them uses English (`stylePrompt`).
   */
  examples?: {
    title: string
    intro: string
    page: string
    picture: string
    preview: string
    /** the colon after a label, when it is not the language's own (English labels elsewhere) */
    colon?: string
  }
  /**
   * The Fonts section (8.1): how to load the style's fonts from the chosen source. A
   * language without it uses English (`stylePrompt`).
   */
  fonts?: {
    title: string
    roles: Record<PromptFontRole, string>
    /** the intro of each source; `download` is followed by `steps` */
    gladoffice: string
    google: string
    /** before the fonts Google Fonts does not have, linked from the GladOffice font site */
    googleMissing: string
    download: string
    steps: string[]
    zip: string
    folder: string
    /** the last line of every source */
    fallback: string
    /** the colon after a label, when it is not the language's own (English labels elsewhere) */
    colon?: string
  }
  /** a user prompt made for a kind opens with this line; absent, with `forKind` */
  forUserKind?: (name: string, kind: PromptKind) => string
  /**
   * The design guide a user prompt ends with (8.1): how to work and the craft rules for any
   * piece, then the chosen kind's own block. Absent in a language not yet translated.
   */
  guide?: {
    process: string
    processLines: string[]
    craft: string
    craftLines: string[]
    kind: Record<PromptKind, { title: string; lines: string[] }>
  }
}

interface PromptOptions {
  purpose: PromptPurpose
  kind?: PromptKind
  /** a `user` prompt made for `kind`: the kind's opening line and page plan (8.1) */
  plan?: boolean
  length?: 'short' | 'full'
  /** absolute addresses of examples of the style in use, for a `user` prompt (8.1) */
  examples?: PromptExample[]
  /** a Fonts section telling the AI how to load the fonts (8.1, Fonts) */
  fonts?: PromptFontOptions
}

export interface PromptFontOptions {
  source: FontSource
  /** the font site, absolute, ending in `/` */
  base?: string
  /** the CJK scripts whose faces to name; default none */
  scripts?: readonly PromptScript[]
}

const FONT_SITE = 'https://font0.gladoffice.com/'

/** a family's stylesheet on the font site */
const fontCssUrl = (slug: string, base = FONT_SITE) => `${base}${slug}/font.css`
/** one face of a family: its files, licence and relative stylesheet, as a zip on the font site */
const fontZipUrl = (slug: string, face: string, base = FONT_SITE) =>
  `${base}${slug}/${slug}-${face}.zip`

/** the weights to ask Google for: each one used, else the nearest Google serves */
function googleWeights(f: PromptFont): number[] {
  const offered = f.google ?? []
  const near = (w: number) =>
    offered.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), offered[0] ?? w)
  return [...new Set(f.weights.map((w) => (offered.includes(w) ? w : near(w))))].sort(
    (a, b) => a - b,
  )
}

/** One Google Fonts css2 address for the fonts it has, or '' for none. */
function googleFontsUrl(fonts: readonly PromptFont[]): string {
  const families = fonts
    .filter((f) => f.google)
    .map((f) => {
      const w = googleWeights(f)
      const name = f.family.replaceAll(' ', '+')
      return w.length === 1 && w[0] === 400
        ? `family=${name}`
        : `family=${name}:wght@${w.join(';')}`
    })
  return families.length
    ? `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`
    : ''
}

const link = (href: string) => `\`<link rel="stylesheet" href="${href}">\``
const fontFamily = (f: PromptFont) => `\`font-family: '${f.family}', ${f.generic};\``

/** The Fonts section's lines (8.1), [] without fonts or strings. */
function fontLines(
  d: StylePromptData,
  s: PromptStrings,
  o: PromptFontOptions,
): { title: string; lines: string[] } {
  const t = s.fonts
  const all = d.fonts.faces ?? []
  if (!t || !all.length) return { title: '', lines: [] }
  const base = o.base ?? FONT_SITE
  const scripts = o.scripts ?? []
  const wanted = all
    .map((f) => ({
      ...f,
      roles: f.roles.filter(
        (r) => !r.includes('-') || scripts.includes(r.split('-')[0] as PromptScript),
      ),
    }))
    .filter((f) => f.roles.length)
  const roles = (f: PromptFont) => f.roles.map((r) => t.roles[r]).join(' / ')
  const colon = t.colon ?? s.punct.colon
  const lines: string[] = []
  if (o.source === 'google') {
    const url = googleFontsUrl(wanted)
    const missing = wanted.filter((f) => !f.google)
    if (url) {
      lines.push(t.google, link(url))
      for (const f of wanted.filter((f) => f.google))
        lines.push(`- ${roles(f)}${colon}${fontFamily(f)}`)
    }
    if (missing.length) {
      lines.push(url ? t.googleMissing : t.gladoffice)
      for (const f of missing)
        lines.push(
          `- ${roles(f)}${colon}${f.family}`,
          `  ${link(fontCssUrl(f.slug, base))}`,
          `  ${fontFamily(f)}`,
        )
    }
  } else if (o.source === 'download') {
    lines.push(t.download, ...t.steps)
    for (const f of wanted)
      lines.push(
        `- ${roles(f)}${colon}${f.family}`,
        ...f.downloads.map((face) => `  ${t.zip}${colon}${fontZipUrl(f.slug, face, base)}`),
        `  ${t.folder}${colon}fonts/${f.slug}/`,
        ...f.downloads.map((face) => `  ${link(`fonts/${f.slug}/font-${face}.css`)}`),
        `  ${fontFamily(f)}`,
      )
  } else {
    lines.push(t.gladoffice)
    for (const f of wanted)
      lines.push(
        `- ${roles(f)}${colon}${f.family}`,
        `  ${link(fontCssUrl(f.slug, base))}`,
        `  ${fontFamily(f)}`,
      )
  }
  lines.push(t.fallback)
  return { title: t.title, lines }
}

/** an example of the style in use: a live web page, a style picture or a template preview */
export interface PromptExample {
  kind: 'page' | 'picture' | 'preview'
  url: string
}

/** The example links section (8.1), '' without links or strings. */
export function examplesSection(s: PromptStrings, examples: readonly PromptExample[]): string {
  const e = s.examples
  if (!e || !examples.length) return ''
  const colon = e.colon ?? s.punct.colon
  return [
    `## ${e.title}`,
    e.intro,
    ...examples.map((x) => `- ${e[x.kind]}${colon}${x.url}`),
    '',
  ].join('\n')
}

const ROLE_ORDER = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

function paletteLines(d: StylePromptData, s: PromptStrings, both: boolean): string[] {
  const sets = (d.lead === 'dark' ? ['dark', 'light'] : ['light', 'dark']) as ('light' | 'dark')[]
  return sets
    .slice(0, both && !d.only ? 2 : 1)
    .flatMap((set) => [
      `${set === 'light' ? s.lightSet : s.darkSet}${s.punct.colon.trimEnd()}`,
      ...ROLE_ORDER.map((r) => `- ${d.palette[set][r]} ${s.roles[r]}`),
    ])
}

/** The prompt text: markdown with short sections, in the data's language. */
export function composePrompt(d: StylePromptData, s: PromptStrings, o: PromptOptions): string {
  const full = o.length !== 'short'
  const kind = o.kind ?? 'deck'
  /** the kind's opening line and page plan: always for a template, for a user when asked */
  const planned = o.purpose === 'template' || (o.purpose === 'user' && !!o.plan && !!o.kind)
  const { colon, stop, space, open, close } = s.punct
  const out: string[] = []
  const section = (title: string, ...lines: (string | false | undefined)[]) => {
    const body = lines.filter((l): l is string => !!l && l.trim() !== '')
    if (body.length) out.push(`## ${title}`, ...body, '')
  }
  const item = (label: string, value: string, detail?: string) =>
    `- ${label}${colon}${value}${detail ? `${open}${detail}${close}` : ''}`
  const intro = planned
    ? (o.purpose === 'user' && s.forUserKind ? s.forUserKind : s.forKind)(d.name, kind)
    : o.purpose === 'user'
      ? s.forUser(d.name)
      : s.forAi(d.name)
  out.push(`# ${d.name}`, '', `${intro}${space}${d.summary}`, s.reference, '')
  section(
    s.look,
    d.look,
    o.purpose !== 'ai' && full && d.voice && `${s.voiceLabel}${colon}${d.voice}`,
  )
  section(s.palette, ...paletteLines(d, s, o.purpose !== 'user' || full))
  section(
    s.type,
    item(s.heading, d.fonts.heading),
    item(s.body, d.fonts.body),
    d.fonts.accent && item(s.accentFace, d.fonts.accent),
    o.purpose !== 'user' && `${s.cjk}${colon}${d.fonts.cjk}${stop}`,
  )
  if (o.fonts) {
    const f = fontLines(d, s, o.fonts)
    if (f.lines.length) out.push(`## ${f.title}`, ...f.lines, '')
  }
  section(
    s.detail,
    item(s.lines, d.lines.name, s.lineDetail(d.lines)),
    item(s.shapes, d.shapes.name, s.shapeDetail(d.shapes)),
    item(s.photos, d.photos),
    full && item(s.icons, d.icons.name, `${d.icons.library}, ${d.icons.weight}`),
  )
  section(
    s.composition,
    `${s.density}${colon}${d.density.name}${stop}${space}${d.density.summary}`,
    s.vary,
    ...d.layouts.map((l) => `- **${l.name}${stop}**${space}${l.how}`),
    (o.purpose !== 'user' || planned) && s.plan[kind](d.layouts.map((l) => l.name)),
  )
  if (o.purpose !== 'ai')
    section(s.pictures, '`' + d.image + '`', o.purpose === 'template' && s.subject)
  section(s.avoid, d.avoid)
  if (full && o.purpose === 'user') section(s.accentOnly, d.accent)
  if (full && o.purpose === 'user' && s.guide) {
    const g = s.guide
    section(g.process, ...g.processLines)
    section(g.craft, ...g.craftLines)
    if (planned) section(g.kind[kind].title, ...g.kind[kind].lines)
  }
  if (s.answerIn) out.push(s.answerIn, '')
  const links = o.purpose === 'user' ? examplesSection(s, o.examples ?? []) : ''
  return out.join('\n').trim() + '\n' + (links ? `\n${links}` : '')
}
