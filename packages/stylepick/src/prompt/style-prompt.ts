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
  fonts: { heading: string; body: string; accent?: string; cjk: string }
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
