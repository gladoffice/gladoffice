// SPDX-License-Identifier: Apache-2.0
// Content first (docs/spec/ai.md, Content first and template tools): the model writes a
// deck's content by role, never its layout; the slides are laid out with a template by
// Keeping content. Pure: the CLI and the in-app agent share it.
import type { ChoiceQuestion } from '@gladoffice/ai-web/decide'
import { keepContent, type KeepResult } from '../keep/apply'
import type { LineMeasurer } from '../keep/fit'
import { DECK_PAGE_ROLES, type ElementRole } from '../roles'
import type { ArtboardDocument, Page, TextElement } from '../types'
import { createPage, createText } from '../utils/factory'

export type DeckPageRole = (typeof DECK_PAGE_ROLES)[number]

/** One slide's content, by role. */
export interface ContentSlide {
  role?: DeckPageRole
  eyebrow?: string
  title?: string
  subtitle?: string
  date?: string
  body?: string
  bullets?: string[]
  quote?: string
  attribution?: string
  contact?: string
  stats?: { value: string; label?: string }[]
  items?: { heading?: string; body?: string }[]
  people?: { name: string; title?: string; body?: string }[]
  notes?: string
}

type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

const MAX_SLIDES = 60
const MAX_ENTRIES = 12
const MAX_CHARS = 4000

const str = { type: 'string' } as const
/** one slide's content: the input schema of write_content and the CLI's `design write` */
export const CONTENT_SLIDE_SCHEMA = {
  type: 'object',
  properties: {
    role: {
      enum: [...DECK_PAGE_ROLES],
      description: 'the kind of slide; leave it out to let GladOffice decide',
    },
    eyebrow: { ...str, description: 'a short kicker above the title' },
    title: str,
    subtitle: str,
    date: str,
    body: { ...str, description: 'a paragraph (or a few, separated by \\n)' },
    bullets: { type: 'array', items: str, description: 'one entry per bullet' },
    quote: str,
    attribution: { ...str, description: 'who said the quote' },
    contact: { ...str, description: 'an address, e-mail, phone or web address' },
    stats: {
      type: 'array',
      description: 'key figures: value "42%", label "margin"',
      items: { type: 'object', properties: { value: str, label: str }, required: ['value'] },
    },
    items: {
      type: 'array',
      description: 'cards, features, steps or agenda entries',
      items: { type: 'object', properties: { heading: str, body: str } },
    },
    people: {
      type: 'array',
      description: 'team members',
      items: {
        type: 'object',
        properties: { name: str, title: { ...str, description: 'job title' }, body: str },
        required: ['name'],
      },
    },
    notes: { ...str, description: 'speaker notes' },
  },
} as const

/** write_content's input */
export const WRITE_CONTENT_INPUT = {
  type: 'object',
  properties: {
    pages: { type: 'array', items: CONTENT_SLIDE_SCHEMA, description: 'the slides, in order' },
    template: { type: 'string', description: 'a template id from template_search' },
    topic: { type: 'string', description: 'what the deck is about, to pick a template' },
  },
  required: ['pages'],
} as const

const TEXT_FIELDS = [
  'eyebrow',
  'title',
  'subtitle',
  'date',
  'body',
  'quote',
  'attribution',
  'contact',
  'notes',
] as const
const LISTS = {
  stats: { value: true, label: false },
  items: { heading: false, body: false },
  people: { name: true, title: false, body: false },
} as const

const plainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: string) => value.slice(0, MAX_CHARS).trim()

/**
 * The slides of a `write_content` input (`{pages}` or the bare array): every field a
 * string where given, at most 60 slides and 12 entries per list. An unknown page role
 * is dropped, to be decided.
 */
export function parseContent(
  input: unknown,
): { ok: true; slides: ContentSlide[] } | { ok: false; errors: string[] } {
  const pages = Array.isArray(input) ? input : plainObject(input) ? input.pages : undefined
  if (!Array.isArray(pages) || !pages.length)
    return { ok: false, errors: ['pages must be a non-empty array of slides'] }
  if (pages.length > MAX_SLIDES)
    return { ok: false, errors: [`a deck has at most ${MAX_SLIDES} slides`] }
  const errors: string[] = []
  const slides = pages.map((raw, i): ContentSlide => {
    const where = `page ${i}`
    if (!plainObject(raw)) {
      errors.push(`${where}: must be an object`)
      return {}
    }
    const slide: ContentSlide = {}
    if ((DECK_PAGE_ROLES as readonly unknown[]).includes(raw.role))
      slide.role = raw.role as DeckPageRole
    for (const field of TEXT_FIELDS) {
      const value = raw[field]
      if (value === undefined || value === null) continue
      if (typeof value !== 'string') errors.push(`${where}: ${field} must be a string`)
      else if (text(value)) slide[field] = text(value)
    }
    if (raw.bullets !== undefined) {
      if (!Array.isArray(raw.bullets) || raw.bullets.some((b) => typeof b !== 'string'))
        errors.push(`${where}: bullets must be an array of strings`)
      else {
        const bullets = (raw.bullets as string[]).map(text).filter(Boolean).slice(0, MAX_ENTRIES)
        if (bullets.length) slide.bullets = bullets
      }
    }
    for (const [list, fields] of Object.entries(LISTS) as [
      keyof typeof LISTS,
      Record<string, boolean>,
    ][]) {
      const value = raw[list]
      if (value === undefined) continue
      if (!Array.isArray(value)) {
        errors.push(`${where}: ${list} must be an array`)
        continue
      }
      const entries = value.slice(0, MAX_ENTRIES).flatMap((entry, k) => {
        if (!plainObject(entry)) {
          errors.push(`${where}: ${list}[${k}] must be an object`)
          return []
        }
        const out: Record<string, string> = {}
        for (const [field, required] of Object.entries(fields)) {
          const v = entry[field]
          if (typeof v === 'string' && text(v)) out[field] = text(v)
          else if (required || (v !== undefined && typeof v !== 'string'))
            errors.push(`${where}: ${list}[${k}].${field} must be a string`)
        }
        return Object.keys(out).length ? [out] : []
      })
      if (entries.length) (slide as Record<string, unknown>)[list] = entries
    }
    const { role: _role, notes: _notes, ...content } = slide
    if (!errors.some((e) => e.startsWith(`${where}:`)) && !Object.keys(content).length)
      errors.push(`${where}: has no content`)
    return slide
  })
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, slides }
}

/** The page role the rules give a slide (docs/spec/ai.md, Decisions). */
export function ruleRole(slide: ContentSlide, index: number, count: number): DeckPageRole {
  if (index === 0) return 'title'
  if (slide.quote) return 'quote'
  if (slide.stats) return 'stats'
  if (slide.people) return 'team'
  const listed = !!(slide.bullets || slide.items)
  if (count > 1 && index === count - 1 && !listed) return 'closing'
  if (!slide.body && !listed) return 'section'
  return 'content'
}

/** what each deck page role holds, for a decision */
const ROLE_CRITERIA: Record<DeckPageRole, string> = {
  title: 'the cover: the deck title and a subtitle',
  section: 'a section divider: a title, maybe a subtitle',
  content: 'a title with body text or bullets',
  'two-content': 'a title with two columns of text side by side',
  comparison: 'two options compared, each with a heading and text',
  picture: 'a large picture with a short title or caption',
  quote: 'a quotation and who said it',
  stats: 'a few key figures with labels',
  agenda: 'the list of topics ahead',
  team: 'people with their names and job titles',
  timeline: 'dated steps or milestones in order',
  closing: 'the last slide: thanks, contact details or a call to action',
}

/** a slide's content as a decision's state: its text by role, the notes left out */
function summary(slide: ContentSlide): Record<string, unknown> {
  const { role: _role, notes: _notes, ...content } = slide
  return content
}

/** One `choice` question per slide without a page role, keyed `slide<index>`. */
export function roleQuestions(
  slides: ContentSlide[],
): Record<string, ChoiceQuestion<DeckPageRole>> {
  const questions: Record<string, ChoiceQuestion<DeckPageRole>> = {}
  slides.forEach((slide, i) => {
    if (slide.role) return
    questions[`slide${i}`] = {
      type: 'choice',
      instructions: {
        task: 'Which kind of presentation slide best holds this content?',
        position: `slide ${i + 1} of ${slides.length}`,
        content: summary(slide),
      },
      criteria: ROLE_CRITERIA,
    }
  })
  return questions
}

/** Each slide's page role: its own, else the decided one, else the rules'. */
export function slideRoles(
  slides: ContentSlide[],
  decided: Partial<Record<number, string>> = {},
): DeckPageRole[] {
  return slides.map((slide, i) => {
    const choice = decided[i]
    if (slide.role) return slide.role
    if ((DECK_PAGE_ROLES as readonly unknown[]).includes(choice)) return choice as DeckPageRole
    return ruleRole(slide, i, slides.length)
  })
}

/** the decided roles of `roleQuestions`' answers, by slide index */
export function decidedRoles(answers: Record<string, unknown> | null | undefined) {
  const out: Record<number, string> = {}
  for (const [key, answer] of Object.entries(answers ?? {})) {
    const index = /^slide(\d+)$/.exec(key)?.[1]
    const choice = plainObject(answer) ? answer.choice : undefined
    if (index !== undefined && typeof choice === 'string') out[Number(index)] = choice
  }
  return out
}

const SIZES: Partial<Record<ElementRole, number>> = {
  eyebrow: 24,
  title: 64,
  subtitle: 36,
  date: 24,
  body: 30,
  list: 30,
  quote: 48,
  attribution: 28,
  stat: 72,
  'stat-label': 24,
  heading: 32,
  name: 32,
  'role-title': 24,
}

/**
 * The slides as pages of role-carrying text (docs/spec/ai.md, Content as slides):
 * stacked in the order of the fields, list entries in rows (each row one role), so
 * reading order is the order the model wrote. Without a template they are the deck.
 */
export function contentDeck(
  slides: ContentSlide[],
  roles: DeckPageRole[],
  size: { width: number; height: number },
): Pages {
  const margin = Math.round(size.width * 0.06)
  const width = size.width - margin * 2
  const pages = slides.map((slide, i): Page => {
    const page = createPage('#ffffff')
    page.role = roles[i]!
    if (slide.notes) page.notes = slide.notes
    let y = margin
    const box = (role: ElementRole, value: string, x: number, w: number, extra = {}) => {
      const fontSize = SIZES[role] ?? 28
      const lines = value
        .split('\n')
        .reduce((n, line) => n + Math.max(1, Math.ceil((line.length * fontSize * 0.55) / w)), 0)
      return createText({
        text: value,
        role,
        x,
        y,
        width: w,
        height: Math.ceil(lines * fontSize * 1.25),
        fontSize,
        fontWeight: role === 'title' || role === 'stat' || role === 'heading' ? 700 : 400,
        ...extra,
      })
    }
    const els: TextElement[] = []
    const add = (role: ElementRole, value: string | undefined, extra = {}) => {
      if (!value) return
      const el = box(role, value, margin, width, extra)
      els.push(el)
      y += el.height + 24
    }
    /** one row per role, entries side by side */
    const rows = (entries: Record<string, string>[], fields: [string, ElementRole][]) => {
      const gap = 32
      const w = (width - gap * (entries.length - 1)) / entries.length
      for (const [field, role] of fields) {
        const row = entries.flatMap((entry, k) =>
          entry[field] ? [box(role, entry[field]!, margin + k * (w + gap), w)] : [],
        )
        if (!row.length) continue
        els.push(...row)
        y += Math.max(...row.map((el) => el.height)) + 24
      }
    }
    add('eyebrow', slide.eyebrow)
    add('title', slide.title)
    add('subtitle', slide.subtitle)
    add('date', slide.date)
    add('body', slide.body)
    if (slide.bullets) add('list', slide.bullets.join('\n'), { listStyle: 'bullet' })
    add('quote', slide.quote)
    add('attribution', slide.attribution)
    add('contact', slide.contact)
    if (slide.stats)
      rows(slide.stats, [
        ['value', 'stat'],
        ['label', 'stat-label'],
      ])
    if (slide.items)
      rows(slide.items, [
        ['heading', 'heading'],
        ['body', 'body'],
      ])
    if (slide.people)
      rows(slide.people, [
        ['name', 'name'],
        ['title', 'role-title'],
        ['body', 'body'],
      ])
    page.elements = els
    return page
  })
  return { width: size.width, height: size.height, pages }
}

/** The slides laid out with a template (Keeping content), every slide redesigned. */
export function writeContent(
  slides: ContentSlide[],
  roles: DeckPageRole[],
  size: { width: number; height: number },
  template: Pages,
  measurer?: LineMeasurer,
): KeepResult {
  return keepContent(contentDeck(slides, roles, size), template, measurer ? { measurer } : {})
}
