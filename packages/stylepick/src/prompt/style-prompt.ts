// SPDX-License-Identifier: Apache-2.0
/**
 * A style's prompt for an AI that makes something in the style (docs/spec/stylepick.md 10): a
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
  density: string
  /** two to four layouts to vary between, the style's favourite first */
  layouts: PromptLayout[]
}

export interface PromptStrings {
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
}

export interface PromptOptions {
  purpose: PromptPurpose
  kind?: PromptKind
  length?: 'short' | 'full'
}

const ROLE_ORDER = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

function paletteLines(d: StylePromptData, s: PromptStrings, both: boolean): string[] {
  const sets = (d.lead === 'dark' ? ['dark', 'light'] : ['light', 'dark']) as ('light' | 'dark')[]
  return sets
    .slice(0, both && !d.only ? 2 : 1)
    .flatMap((set) => [
      `${set === 'light' ? s.lightSet : s.darkSet}:`,
      ...ROLE_ORDER.map((r) => `- ${d.palette[set][r]} ${s.roles[r]}`),
    ])
}

/** The prompt text: markdown with short sections, in the data's language. */
export function composePrompt(d: StylePromptData, s: PromptStrings, o: PromptOptions): string {
  const full = o.length !== 'short'
  const kind = o.kind ?? 'deck'
  const out: string[] = []
  const section = (title: string, ...lines: (string | false | undefined)[]) => {
    const body = lines.filter((l): l is string => !!l && l.trim() !== '')
    if (body.length) out.push(`## ${title}`, ...body, '')
  }
  const intro =
    o.purpose === 'template'
      ? s.forKind(d.name, kind)
      : o.purpose === 'user'
        ? s.forUser(d.name)
        : s.forAi(d.name)
  out.push(`# ${d.name}`, '', `${intro} ${d.summary}`, s.reference, '')
  section(s.look, d.look, o.purpose !== 'ai' && full && d.voice && `${s.voiceLabel}: ${d.voice}`)
  section(s.palette, ...paletteLines(d, s, o.purpose !== 'user' || full))
  section(
    s.type,
    `- ${s.heading}: ${d.fonts.heading}`,
    `- ${s.body}: ${d.fonts.body}`,
    d.fonts.accent && `- ${s.accentFace}: ${d.fonts.accent}`,
    o.purpose !== 'user' && `${s.cjk}: ${d.fonts.cjk}.`,
  )
  section(
    s.detail,
    `- ${s.lines}: ${d.lines.name} (${s.lineDetail(d.lines)})`,
    `- ${s.shapes}: ${d.shapes.name} (${s.shapeDetail(d.shapes)})`,
    `- ${s.photos}: ${d.photos}`,
    full && `- ${s.icons}: ${d.icons.name} (${d.icons.library}, ${d.icons.weight})`,
  )
  const names = d.layouts.map((l) => l.name)
  section(
    s.composition,
    `${s.density}: ${d.density}`,
    `${s.vary}`,
    ...d.layouts.map((l) => `- **${l.name}.** ${l.how}`),
    o.purpose !== 'user' && s.plan[kind](names),
  )
  if (o.purpose !== 'ai')
    section(s.pictures, '`' + d.image + '`', o.purpose === 'template' && s.subject)
  section(s.avoid, d.avoid)
  if (full && o.purpose === 'user') section(s.accentOnly, d.accent)
  if (s.answerIn) out.push(s.answerIn, '')
  return out.join('\n').trim() + '\n'
}
