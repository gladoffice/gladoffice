// SPDX-License-Identifier: Apache-2.0
// Content first (docs/spec/ai.md, Content first and template tools): the model writes a
// deck's, design's, website's or app's content by role, never its layout; the pages are
// laid out with a template by Keeping content. Pure: the CLI and the in-app agent share it.
import type { ChoiceQuestion } from '@gladoffice/ai-web/decide'
import { didYouMean } from '@gladoffice/platform/op-catalog'
import { rtlParagraphs } from '@gladoffice/platform/text-direction'
import { keepContent, type KeepResult } from '../keep/apply'
import type { LineMeasurer } from '../keep/fit'
import {
  APP_PAGE_ROLES,
  DECK_PAGE_ROLES,
  PAGE_ROLES,
  PAGE_ROLES_BY_KIND as KIND_PAGE_ROLES,
  SITE_PAGE_ROLES,
  type ElementRole,
  type PageRole,
} from '../roles'
import type {
  ArtboardDocument,
  DocKind,
  ElementLink,
  GroupElement,
  Page,
  TextElement,
} from '../types'
import { directed, setParagraphs, textParagraphs } from '../text/runs'
import { createPage, createText } from '../utils/factory'
import { uid } from '../utils/id'
import { pageHeightTo, slideScale } from '../utils/pages'
import { fitScriptFonts } from './script-fonts'

type DeckPageRole = (typeof DECK_PAGE_ROLES)[number]

/** One page's content (a slide, a design page, a website page, an app screen), by role. */
export interface ContentSlide {
  role?: PageRole
  brand?: string
  nav?: string[]
  eyebrow?: string
  title?: string
  subtitle?: string
  date?: string
  time?: string
  location?: string
  body?: string
  bullets?: string[]
  cta?: string
  /**
   * where the cta goes: a URL (https:, mailto:, tel:), `page:N`, the N-th page given (from
   * 0), `#anchor` on its own page or `page:N#anchor`: an element id or a section (`form`, `cta`)
   */
  ctaLink?: string
  price?: string
  quote?: string
  attribution?: string
  contact?: string
  footer?: string
  stats?: { value: string; label?: string }[]
  items?: { heading?: string; body?: string; price?: string }[]
  people?: { name: string; title?: string; body?: string }[]
  notes?: string
}

type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

export const MAX_SLIDES = 60
const MAX_ENTRIES = 12
/** a button's page target: `page:N`, `#anchor` (its own page) or `page:N#anchor` */
const CTA_TARGET = /^(?=.)(?:page:(\d+))?(?:#([^\s#]+))?$/
const MAX_CHARS = 4000

const str = { type: 'string' } as const
/** one page's content: the input schema of write_content and the CLI's `design write` */
const CONTENT_SLIDE_SCHEMA = {
  type: 'object',
  properties: {
    role: {
      enum: [...PAGE_ROLES],
      description:
        'of the document’s kind: slide (title, stats…), website page (home, contact…) or app screen (list, detail…); none for a design; left out, GladOffice decides',
    },
    brand: { ...str, description: 'website or app: the name in the header' },
    nav: { type: 'array', items: str, description: 'website: link labels' },
    eyebrow: { ...str, description: 'a short kicker above the title' },
    title: str,
    subtitle: str,
    date: str,
    time: str,
    location: str,
    body: { ...str, description: 'a paragraph (or a few, separated by \\n)' },
    bullets: { type: 'array', items: str },
    cta: { ...str, description: 'a button’s text' },
    ctaLink: {
      ...str,
      description:
        'its target: an https:, mailto: or tel: URL, page:N (0-based), #<section or element id> on its page, or page:N#<id>',
    },
    price: str,
    quote: str,
    attribution: { ...str, description: 'who said it' },
    contact: { ...str, description: 'address, e-mail, phone or web address' },
    footer: str,
    stats: {
      type: 'array',
      description: 'key figures: value "42%", label "margin"',
      items: { type: 'object', properties: { value: str, label: str }, required: ['value'] },
    },
    items: {
      type: 'array',
      description: 'cards, features, steps, agenda entries, menu dishes or pricing tiers',
      items: { type: 'object', properties: { heading: str, body: str, price: str } },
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
    notes: { ...str, description: 'speaker notes (presentations)' },
  },
} as const

export const WRITE_CONTENT_INPUT = {
  type: 'object',
  properties: {
    pages: { type: 'array', items: CONTENT_SLIDE_SCHEMA },
    template: { type: 'string' },
    topic: str,
  },
  required: ['pages'],
} as const

/** the content format as `guide design write-content` prints it, from the schema the input is checked against */
export function contentGuide(): string {
  const field = ([name, p]: [string, Record<string, unknown>]) => {
    const entry =
      (p.items as
        | { properties?: Record<string, { description?: string }>; required?: string[] }
        | undefined) ?? {}
    const sub = entry.properties
      ? ` of {${Object.entries(entry.properties)
          .map(([k, s]) =>
            entry.required?.includes(k)
              ? `${k} (required)`
              : s.description
                ? `${k} (${s.description})`
                : k,
          )
          .join(', ')}}`
      : ''
    const kind = p.type === 'array' ? `array${sub || ' of strings'}` : 'text'
    const about = typeof p.description === 'string' ? `: ${p.description}` : ''
    return `- ${name}: ${name === 'role' ? 'a page role' : kind}${about}`
  }
  const example = {
    topic: 'a bakery',
    pages: [
      { role: 'home', brand: 'Morrow Bakery', title: 'Slow bread', cta: 'See the menu' },
      {
        role: 'services',
        title: 'Menu',
        items: [{ heading: 'Dark rye', body: 'Seeded, keeps a week.', price: '£6.00' }],
      },
      { role: 'team', title: 'Team', people: [{ name: 'Ana Ruiz', title: 'CEO' }] },
      { role: 'stats', title: 'Why now', stats: [{ value: '1 in 50', label: 'units claim' }] },
    ],
  }
  return [
    '# Content for design write (write_content)',
    '',
    '`design write <file> --content <file|-> [--template <id>]` takes {"topic"?, "template"?, "pages": [page, …]} or the bare array: one page per slide, website page or app screen, written by role, never layout. GladOffice lays it out with the template.',
    '',
    'Page fields (each optional; a page needs one besides role and notes):',
    ...Object.entries(CONTENT_SLIDE_SCHEMA.properties).map((e) =>
      field(e as [string, Record<string, unknown>]),
    ),
    '',
    "A roadmap step is an item whose heading is its date. A button (cta) goes to its ctaLink; without one it keeps the template's link only while its text names the page that link goes to (See the menu → Menu), else the link is dropped and the result warns link_dropped (detail.droppedLinks).",
    '',
    'A template may have several pages of one role, for three, four or five entries: each page takes the one made for as many (design search lists them in pageEntries).',
    '',
    `At most ${MAX_SLIDES} pages and ${MAX_ENTRIES} entries per list. A field not named here is ignored with an unknown_field warning that names the one likely meant (did_you_mean: people[].role → title, items[].title → heading, items[].description → body); extra keys such as id or image do not stop the write.`,
    '',
    'The result lists what did not fit: detail.unplaced (text in the speaker notes or on an added page), detail.emptySections (template sections left without text), detail.requested and detail.added (pages added for entries that did not fit).',
    '',
    `Example: ${JSON.stringify(example)}`,
  ].join('\n')
}

const TEXT_FIELDS = [
  'brand',
  'eyebrow',
  'title',
  'subtitle',
  'date',
  'time',
  'location',
  'body',
  'cta',
  'ctaLink',
  'price',
  'quote',
  'attribution',
  'contact',
  'footer',
  'notes',
] as const
const STRING_LISTS = ['bullets', 'nav'] as const
const LISTS = {
  stats: { value: true, label: false },
  items: { heading: false, body: false, price: false },
  people: { name: true, title: false, body: false },
} as const

const plainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: string) => value.slice(0, MAX_CHARS).trim()

const PAGE_FIELDS: readonly string[] = [
  'role',
  ...TEXT_FIELDS,
  ...STRING_LISTS,
  ...Object.keys(LISTS),
]
/** a field the content format does not take: ignored, and said with the field likely meant */
export interface IgnoredField {
  field: string
  did_you_mean?: string
  message: string
}

// names the trial of 2026-12-11 used that no spelling distance finds: people[].role,
// items[].title and items[].description
const ALIASES: Record<string, string> = { role: 'title', title: 'heading', description: 'body' }

function ignoredFields(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
): IgnoredField[] {
  return Object.keys(raw)
    .filter((k) => !allowed.includes(k))
    .map((k) => {
      const alias = ALIASES[k]
      const guess = alias && allowed.includes(alias) ? alias : didYouMean(k, allowed)
      const field = `${path}${k}`
      return {
        field,
        ...(guess ? { did_you_mean: guess } : {}),
        message: `unknown field "${field}"${guess ? ` (did you mean "${guess}"?)` : ''}; fields: ${allowed.join(', ')}; ignored`,
      }
    })
}

/**
 * The pages of a `write_content` input (`{pages}` or the bare array): every field a
 * string where given, at most 60 pages and 12 entries per list. A page role that is not
 * one of the kind's is dropped, to be decided.
 */
export function parseContent(
  input: unknown,
  kind: DocKind = 'deck',
): { ok: true; slides: ContentSlide[]; ignored: IgnoredField[] } | { ok: false; errors: string[] } {
  const pages = Array.isArray(input) ? input : plainObject(input) ? input.pages : undefined
  if (!Array.isArray(pages) || !pages.length)
    return { ok: false, errors: ['pages must be a non-empty array of pages'] }
  if (pages.length > MAX_SLIDES)
    return { ok: false, errors: [`a document has at most ${MAX_SLIDES} pages`] }
  const errors: string[] = []
  const ignored: IgnoredField[] = []
  const slides = pages.map((raw, i): ContentSlide => {
    const where = `page ${i}`
    if (!plainObject(raw)) {
      errors.push(`${where}: must be an object`)
      return {}
    }
    const slide: ContentSlide = {}
    ignored.push(...ignoredFields(raw, PAGE_FIELDS, `pages[${i}].`))
    if ((KIND_PAGE_ROLES[kind] as readonly unknown[]).includes(raw.role))
      slide.role = raw.role as PageRole
    for (const field of TEXT_FIELDS) {
      const value = raw[field]
      if (value === undefined || value === null) continue
      if (typeof value !== 'string') errors.push(`${where}: ${field} must be a string`)
      else if (text(value)) slide[field] = text(value)
    }
    if (slide.ctaLink && !slide.cta) {
      ignored.push({
        field: `pages[${i}].ctaLink`,
        message: `pages[${i}].ctaLink has no cta to link; ignored`,
      })
      delete slide.ctaLink
    }
    const to = slide.ctaLink
    const target = to && CTA_TARGET.exec(to)
    if (
      to &&
      !(target
        ? target[1] === undefined || Number(target[1]) < pages.length
        : /^(https?:|mailto:|tel:)/.test(to))
    )
      errors.push(
        `${where}: ctaLink must be an https:, mailto: or tel: address, page:N (0 to ${pages.length - 1}), #<section or element id> on this page or page:N#<section or element id>`,
      )
    for (const list of STRING_LISTS) {
      const value = raw[list]
      if (value === undefined) continue
      if (!Array.isArray(value) || value.some((b) => typeof b !== 'string'))
        errors.push(`${where}: ${list} must be an array of strings`)
      else {
        const entries = (value as string[]).map(text).filter(Boolean).slice(0, MAX_ENTRIES)
        if (entries.length) slide[list] = entries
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
        ignored.push(...ignoredFields(entry, Object.keys(fields), `pages[${i}].${list}[${k}].`))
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
  return errors.length ? { ok: false, errors: errors.slice(0, 20) } : { ok: true, slides, ignored }
}

/** The page role the rules give a page (docs/spec/ai.md, Decisions); none in a design. */
export function ruleRole(
  slide: ContentSlide,
  index: number,
  count: number,
  kind: DocKind = 'deck',
): PageRole | undefined {
  if (kind === 'design' || kind === 'video') return undefined
  if (kind === 'site') {
    if (index === 0) return 'home'
    if (slide.items?.some((i) => i.price)) return 'services'
    if (slide.people) return 'about'
    if (slide.contact && !slide.items) return 'contact'
    return slide.items ? 'services' : 'other'
  }
  if (kind === 'app') {
    if (index === 0) return 'home'
    if (slide.items || slide.bullets || slide.people) return 'list'
    return slide.body ? 'detail' : 'other'
  }
  if (index === 0) return 'title'
  if (slide.quote) return 'quote'
  if (slide.stats) return 'stats'
  if (slide.people) return 'team'
  // priced entries are tiers set side by side
  if (slide.items?.some((i) => i.price)) return 'comparison'
  const listed = !!(slide.bullets || slide.items)
  if (count > 1 && index === count - 1 && !listed) return 'closing'
  if (!slide.body && !listed) return 'section'
  return 'content'
}

/** what each page role holds, for a decision */
const DECK_CRITERIA: Record<DeckPageRole, string> = {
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
const SITE_CRITERIA: Record<(typeof SITE_PAGE_ROLES)[number], string> = {
  home: 'the front page: what it is, the main sections and a call to action',
  about: 'who is behind it: story, team, values',
  services: 'what is offered: services, products, features, plans or prices',
  work: 'past work: a portfolio, projects or case studies',
  contact: 'how to get in touch: address, e-mail, phone, a form, a visit or a booking',
  events: 'dated events: a programme, sessions, fixtures or a calendar',
  article: 'one article or a text page (about, imprint, privacy, terms)',
  archive: 'a list of articles or news, by category or tag',
  'not-found': 'the page an unknown address shows, with a link home',
  other: 'anything else',
}
const APP_CRITERIA: Record<(typeof APP_PAGE_ROLES)[number], string> = {
  onboarding: 'a welcome screen that introduces the app',
  home: 'the main screen: an overview or dashboard',
  list: 'a list of things to pick from',
  detail: 'one thing in detail',
  form: 'a form to fill in',
  profile: 'a person’s profile',
  settings: 'settings and preferences',
  other: 'anything else',
}
const CRITERIA: Record<DocKind, Record<string, string> | null> = {
  deck: DECK_CRITERIA,
  site: SITE_CRITERIA,
  app: APP_CRITERIA,
  design: null,
  video: null,
}
const KIND_NAMES: Record<DocKind, string> = {
  deck: 'presentation slide',
  site: 'website page',
  app: 'app screen',
  design: 'design',
  video: 'video scene',
}

/** a slide's content as a decision's state: its text by role, the notes left out */
function summary(slide: ContentSlide): Record<string, unknown> {
  const { role: _role, notes: _notes, ...content } = slide
  return content
}

/**
 * One `choice` question per page without a page role, keyed `slide<index>` in a deck
 * and `page<index>` elsewhere; none in a design.
 */
export function roleQuestions(
  slides: ContentSlide[],
  kind: DocKind = 'deck',
): Record<string, ChoiceQuestion<PageRole>> {
  const criteria = CRITERIA[kind]
  const questions: Record<string, ChoiceQuestion<PageRole>> = {}
  if (!criteria) return questions
  const name = KIND_NAMES[kind]
  const key = kind === 'deck' ? 'slide' : 'page'
  slides.forEach((slide, i) => {
    if (slide.role) return
    questions[`${key}${i}`] = {
      type: 'choice',
      instructions: {
        task: `Which kind of ${name} best holds this content?`,
        position: `${kind === 'deck' ? 'slide' : 'page'} ${i + 1} of ${slides.length}`,
        content: summary(slide),
      },
      criteria: criteria as Record<PageRole, string>,
    }
  })
  return questions
}

/** Each page's role: its own, else the decided one, else the rules'; none in a design. */
export function slideRoles(
  slides: ContentSlide[],
  decided: Partial<Record<number, string>> = {},
  kind: DocKind = 'deck',
): (PageRole | undefined)[] {
  return slides.map((slide, i) => {
    const choice = decided[i]
    if (slide.role) return slide.role
    if ((KIND_PAGE_ROLES[kind] as readonly unknown[]).includes(choice)) return choice as PageRole
    return ruleRole(slide, i, slides.length, kind)
  })
}

/** the decided roles of `roleQuestions`' answers, by page index */
export function decidedRoles(answers: Record<string, unknown> | null | undefined) {
  const out: Record<number, string> = {}
  for (const [key, answer] of Object.entries(answers ?? {})) {
    const index = /^(?:slide|page)(\d+)$/.exec(key)?.[1]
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

/** a website's brand, links and footer, given once, on every page that has none */
function repeatChrome(slides: ContentSlide[]): ContentSlide[] {
  const brand = slides.find((s) => s.brand)?.brand
  const nav = slides.find((s) => s.nav)?.nav
  const footer = slides.find((s) => s.footer)?.footer
  return slides.map((s) => ({
    ...s,
    ...(brand && !s.brand ? { brand } : {}),
    ...(nav && !s.nav ? { nav } : {}),
    ...(footer && !s.footer ? { footer } : {}),
  }))
}

// a random id like every other (no counter: two branches adding content never collide)
const groupBase = (tag: string) => ({
  id: `content-${tag}-${uid()}`,
  type: 'group' as const,
  rotation: 0,
  opacity: 1,
})

/**
 * The pages as role-carrying text (docs/spec/ai.md, Content as slides): stacked in the
 * order of the fields, list entries in rows (each row one role) and each entry one item
 * group (a card), so reading order is the
 * order the model wrote. Without a template they are the document: sizes scale with the
 * page width and a website's page grows to hold its content.
 */
export function contentDeck(
  slides: ContentSlide[],
  roles: (PageRole | undefined)[],
  size: { width: number; height: number },
  kind: DocKind = 'deck',
  collections: ReadonlySet<number> = new Set(),
  /** text larger than a page made for a template to take its content from */
  scale = 1,
): Pages {
  /** a portrait slide: larger text, the entries one under the other */
  const tall = kind === 'deck' && size.height > size.width
  const k = (tall ? slideScale(size) : Math.min(1, Math.max(0.4, size.width / 1920))) * scale
  const margin = Math.round(size.width * 0.06)
  const width = size.width - margin * 2
  const gap = Math.round(24 * k)
  const pages = (kind === 'site' ? repeatChrome(slides) : slides).map((slide, i): Page => {
    const page = createPage('#ffffff')
    const role = roles[i]
    if (role) page.role = role
    if (slide.notes) page.notes = slide.notes
    let y = margin
    const box = (role: ElementRole, value: string, x: number, w: number, extra = {}) => {
      const fontSize = Math.round((SIZES[role] ?? 28) * k)
      const lines = value
        .split('\n')
        .reduce((n, line) => n + Math.max(1, Math.ceil((line.length * fontSize * 0.55) / w)), 0)
      const el = createText({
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
      // as typed there: a Latin line beside right-to-left ones runs with them
      if (rtlParagraphs(value.split('\n')).includes(true))
        setParagraphs(
          el,
          textParagraphs(el).map((p) => directed(p, true, el)),
        )
      return el
    }
    const els: (TextElement | GroupElement)[] = []
    const add = (role: ElementRole, value: string | undefined, extra = {}) => {
      if (!value) return
      const el = box(role, value, margin, width, extra)
      els.push(el)
      y += el.height + gap
    }
    /** one row per role, entries side by side, each entry one item group (a card); or, for a template page with a collection, one item each */
    const rows = (entries: Record<string, string>[], fields: [string, ElementRole][]) => {
      const space = Math.round(32 * k)
      const across = tall && !collections.has(i) ? 1 : entries.length
      const w = (width - space * (across - 1)) / across
      if (collections.has(i)) {
        const items = entries.map((entry, n): GroupElement => {
          let iy = 0
          const children = fields.flatMap(([field, role]) => {
            if (!entry[field]) return []
            const el = box(role, entry[field]!, 0, w)
            el.y = iy
            iy += el.height + gap
            return [el]
          })
          return {
            ...groupBase(`item-${i}-${n}`),
            role: 'item',
            x: n * (w + space),
            y: 0,
            width: w,
            height: Math.max(1, iy - gap),
            children,
          }
        })
        const height = Math.max(...items.map((it) => it.height))
        els.push({
          ...groupBase(`collection-${i}`),
          role: 'collection',
          x: margin,
          y,
          width,
          height,
          children: items,
        })
        y += height + gap
        return
      }
      // rows of one role each, every entry's texts then grouped as one item (a card)
      const columns: TextElement[][] = entries.map(() => [])
      for (let first = 0; first < entries.length; first += across)
        for (const [field, role] of fields) {
          const row = entries.slice(first, first + across).flatMap((entry, n) => {
            if (!entry[field]) return []
            const el = box(role, entry[field]!, margin + n * (w + space), w)
            columns[first + n]!.push(el)
            return [el]
          })
          if (!row.length) continue
          y += Math.max(...row.map((el) => el.height)) + gap
        }
      columns.forEach((children, n) => {
        if (!children.length) return
        const { x, y: top } = children[0]!
        const bottom = Math.max(...children.map((el) => el.y + el.height))
        els.push({
          ...groupBase(`entry-${i}-${n}`),
          role: 'item',
          x,
          y: top,
          width: w,
          height: Math.max(1, bottom - top),
          children: children.map((el) => ({ ...el, x: el.x - x, y: el.y - top })),
        })
      })
    }
    add('brand', slide.brand)
    if (slide.nav)
      rows(
        slide.nav.map((label) => ({ label })),
        [['label', 'nav']],
      )
    add('eyebrow', slide.eyebrow)
    add('title', slide.title)
    add('subtitle', slide.subtitle)
    add('date', slide.date)
    add('time', slide.time)
    add('location', slide.location)
    add('body', slide.body)
    if (slide.bullets) add('list', slide.bullets.join('\n'), { listStyle: 'bullet' })
    // a page:N target becomes the written page's id once every page has one (below)
    const to = slide.ctaLink && CTA_TARGET.exec(slide.ctaLink)
    const link: ElementLink | undefined = to
      ? { page: `page:${to[1] ?? i}`, ...(to[2] ? { element: to[2] } : {}) }
      : slide.ctaLink
        ? { url: slide.ctaLink }
        : undefined
    add('cta', slide.cta, link ? { link } : {})
    add('price', slide.price)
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
        ['price', 'price'],
        ['body', 'body'],
      ])
    if (slide.people)
      rows(slide.people, [
        ['name', 'name'],
        ['title', 'role-title'],
        ['body', 'body'],
      ])
    add('footer', slide.footer)
    page.elements = els
    if (kind === 'site' && y - gap + margin > size.height)
      page.height = pageHeightTo(y - gap + margin)
    return page
  })
  for (const el of pages.flatMap((p) => p.elements)) {
    const n = el.link && 'page' in el.link ? /^page:(\d+)$/.exec(el.link.page)?.[1] : undefined
    if (n !== undefined && el.link && 'page' in el.link) el.link.page = pages[Number(n)]!.id
  }
  return { width: size.width, height: size.height, pages }
}

/** what `writeContent` reports besides Keeping content's result */
export interface WriteResult extends KeepResult {
  /** pages added by splitting pages whose entries outnumbered the template page's slots */
  split: number
  /** texts given a family that draws their script */
  fonts: { from: string; to: string; count: number }[]
}

const LIST_FIELDS = ['stats', 'items', 'people'] as const

/**
 * The pages again with each page whose entries did not all find a slot split into
 * pages of at most as many entries as did (docs/spec/ai.md, Writing it out); null when none is.
 */
function splitSlides(
  slides: ContentSlide[],
  roles: (PageRole | undefined)[],
  first: Pick<KeepResult, 'unplaced'>,
): {
  slides: ContentSlide[]
  roles: (PageRole | undefined)[]
  /** the index of the page each came from */
  from: number[]
  split: number
} | null {
  const out: ContentSlide[] = []
  const outRoles: (PageRole | undefined)[] = []
  const from: number[] = []
  let split = 0
  slides.forEach((slide, i) => {
    const texts = first.unplaced.filter((u) => u.source === i).flatMap((u) => u.texts)
    for (const field of LIST_FIELDS) {
      const entries = slide[field] as Record<string, string>[] | undefined
      if (!texts.length || !entries || entries.length < 2) continue
      // the unplaced texts as a multiset, matched from the last entry back (slots fill in
      // order): entries that share a value, such as six "10%", count once each
      const left = new Map<string, number>()
      for (const t of texts) left.set(t, (left.get(t) ?? 0) + 1)
      let missing = 0
      for (const e of [...entries].reverse()) {
        const values = Object.values(e).filter((v) => (left.get(v) ?? 0) > 0)
        if (!values.length) continue
        missing++
        for (const v of values) left.set(v, left.get(v)! - 1)
      }
      const held = entries.length - missing
      if (!missing || held < 1) continue
      // about as many on each page: six entries where five fit are three and three
      const room = Math.ceil(entries.length / Math.ceil(entries.length / held))
      for (let k = 0; k < entries.length; k += room) {
        const chunk = entries.slice(k, k + room)
        out.push(
          k === 0
            ? { ...slide, [field]: chunk }
            : {
                ...(slide.role ? { role: slide.role } : {}),
                ...(slide.eyebrow ? { eyebrow: slide.eyebrow } : {}),
                ...(slide.title ? { title: slide.title } : {}),
                [field]: chunk,
              },
        )
        outRoles.push(roles[i])
        from.push(i)
      }
      split++
      return
    }
    out.push(slide)
    outRoles.push(roles[i])
    from.push(i)
  })
  // a page:N target follows its page to its new place
  const moved = out.map((s) => {
    const to = s.ctaLink && CTA_TARGET.exec(s.ctaLink)
    return to?.[1]
      ? { ...s, ctaLink: `page:${from.indexOf(Number(to[1]))}${to[2] ? `#${to[2]}` : ''}` }
      : s
  })
  return split && out.length <= MAX_SLIDES ? { slides: moved, roles: outRoles, from, split } : null
}

/**
 * The pages laid out with a template (Keeping content), every page redesigned; outside a
 * deck, text with no slot goes to new pages. A page with more entries than its template
 * page's slots becomes several, a long text grows upward before it shrinks and every text
 * takes a family that draws its script (docs/spec/ai.md, Writing it out).
 */
export function writeContent(
  slides: ContentSlide[],
  roles: (PageRole | undefined)[],
  size: { width: number; height: number },
  template: Pages,
  measurer?: LineMeasurer,
  kind: DocKind = 'deck',
): WriteResult {
  const lay = (s: ContentSlide[], r: (PageRole | undefined)[], c?: ReadonlySet<number>) =>
    keepContent(contentDeck(s, r, size, kind, c), template, {
      spill: kind !== 'deck',
      reflow: true,
      ...(measurer ? { measurer } : {}),
    })
  let first = lay(slides, roles)
  // entries left over may fit the template page's collection (an agenda's items in
  // repeated item groups): offered as items of a collection, they fill it
  const listed = new Set(
    first.unplaced
      .map((u) => u.source)
      .filter((i) => LIST_FIELDS.some((f) => ((slides[i]?.[f] as unknown[]) ?? []).length > 1)),
  )
  let collections: ReadonlySet<number> = new Set()
  if (listed.size) {
    const grouped = lay(slides, roles, listed)
    // kept where the template page has a collection and fewer texts are left over
    // (a page without one would only get the entries as one list)
    const lostOn = (r: Pick<KeepResult, 'unplaced'>, i: number) =>
      r.unplaced.filter((u) => u.source === i).reduce((n, u) => n + u.texts.length, 0)
    const kept = new Set(
      [...listed].filter(
        (i) =>
          hasCollection(grouped.pages[pageOf(grouped, i)]) && lostOn(grouped, i) < lostOn(first, i),
      ),
    )
    if (kept.size) {
      first = kept.size === listed.size ? grouped : lay(slides, roles, kept)
      collections = kept
    }
  }
  const again = splitSlides(slides, roles, first)
  // continuation pages of a page laid as a collection are collections too
  const result = again
    ? lay(
        again.slides,
        again.roles,
        new Set(again.from.flatMap((source, i) => (collections.has(source) ? [i] : []))),
      )
    : first
  const split = again ? again.slides.length - slides.length : 0
  return { ...result, split, fonts: fitScriptFonts(result.pages) }
}

/** where the page written from slide `i` is: each page is followed by its spill page, if any */
const pageOf = (r: Pick<KeepResult, 'unplaced'>, i: number) =>
  i + r.unplaced.filter((u) => u.source < i && typeof u.to === 'number').length

/** the page holds a collection (repeated item groups) */
function hasCollection(page: Page | undefined): boolean {
  const walk = (els: Page['elements']): boolean =>
    els.some((el) => el.type === 'group' && (el.role === 'collection' || walk(el.children)))
  return !!page && walk(page.elements)
}

/** the text each page had no slot for, for the model: excerpts and where they went */
export function unplacedReport(result: Pick<KeepResult, 'unplaced'>) {
  return result.unplaced.map(({ page, to, texts }) => ({
    page,
    to,
    texts: texts.map((t) => (t.length > 80 ? `${t.slice(0, 79)}…` : t)),
  }))
}

export const UNPLACED_HINT =
  'These texts found no slot on their template page. Use fewer or shorter entries, another template, or design_apply to add elements for them, or tell the user which texts were left out.'
