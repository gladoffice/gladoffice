// SPDX-License-Identifier: Apache-2.0
// A document's outline as a deck's content (docs/spec/conversions.md, 12): headings become
// slides, lists bullets, short subsections cards. No AI. Shared by Batch convert and the CLI,
// which lay the pages out as `write_content` does (./content.ts).
import { Lexer, type Token, type Tokens } from 'marked'
import type { ArtboardDocument, Page } from '../types'
import { createDocument } from '../utils/factory'
import { contentDeck, MAX_SLIDES, slideRoles, type ContentSlide } from './content'
import { fitScriptFonts } from './script-fonts'

/** what a slide holds before it goes on to the next one */
const MAX_BULLETS = 7
const MAX_CARDS = 6
/** a text shown as written; a longer one shows its first sentences and is kept in the notes */
const SHORT_BODY = 320
const SHORT_CARD = 200
/** the characters of bullets one slide holds */
const SLIDE_TEXT = 1000
const DECK_SIZE = { width: 1920, height: 1080 }

interface Section {
  title: string
  depth: number
  blocks: Token[]
  children: Section[]
}

/** the pictures met, which a content page has no place for */
interface Left {
  pictures: number
  /** a website has room for the whole text: nothing is shortened or moved to the notes */
  whole?: boolean
}

export interface OutlineContent extends Left {
  slides: ContentSlide[]
}

/** The tokens' text without its formatting. */
function plain(tokens: readonly Token[] | undefined, left: Left): string {
  return (tokens ?? [])
    .map((token) => {
      if (token.type === 'image') {
        left.pictures++
        return ''
      }
      if (token.type === 'br') return '\n'
      if (token.type === 'html') return ''
      return 'tokens' in token && token.tokens
        ? plain(token.tokens, left)
        : 'text' in token
          ? String(token.text)
          : ''
    })
    .join('')
}
const textOf = (tokens: readonly Token[] | undefined, left: Left) => plain(tokens, left).trim()

/** A list's entries, a nested list's after the entry they belong to. */
function bulletsOf(list: Tokens.List, left: Left): string[] {
  return list.items.flatMap((item) => {
    const own = item.tokens
      .filter((t) => t.type !== 'list')
      .map((t) => textOf([t], left))
      .filter(Boolean)
      .join(' ')
      .replace(/\s*\n\s*/g, ' ')
    const nested = item.tokens.filter((t): t is Tokens.List => t.type === 'list')
    return [...(own ? [own] : []), ...nested.flatMap((inner) => bulletsOf(inner, left))]
  })
}

const firstSentence = (text: string): string => {
  const [first] = new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)
  return first?.segment.trim() ?? text
}

/** a text as it fits an entry of a slide: whole, else its start (the notes keep the whole) */
const brief = (text: string, most: number, { whole }: Left): string => {
  if (whole || text.length <= most) return text
  const first = firstSentence(text)
  return first.length <= most ? first : `${first.slice(0, most - 1).trimEnd()}…`
}

/** the texts shortened by `brief`, for the notes; undefined for none */
const wholeOf = (texts: readonly string[], most: number, { whole }: Left) => {
  if (whole) return undefined
  const long = texts.filter((t) => t.length > most)
  return long.length ? { notes: long.join('\n\n') } : undefined
}

/** Entries over as many pages as they need, about as many on each. */
function chunks<T>(all: readonly T[], most: number): T[][] {
  const size = Math.ceil(all.length / Math.ceil(all.length / most))
  const pages: T[][] = []
  for (let i = 0; i < all.length; i += size) pages.push(all.slice(i, i + size))
  return pages
}

const cellsOf = (table: Tokens.Table, left: Left) =>
  [table.header, ...table.rows].map((row) => row.map((cell) => textOf(cell.tokens, left)))

const FIGURE = /^\D{0,3}\d[\d.,\s]*\D{0,3}$/

/** A table's rows: a few figures with their labels as stats, else a card a row. */
function tableSlides(table: Tokens.Table, left: Left): ContentSlide[] {
  const [first, ...rest] = cellsOf(table, left)
  // Word's table without a header row comes with an empty one: its first row names the columns
  const [head, ...rows] = first!.some(Boolean) ? [first, ...rest] : rest
  if (!rows.length) return []
  // figures as stats leave the columns' names out
  if (
    !left.whole &&
    head!.length === 2 &&
    rows.length <= 4 &&
    rows.every(([, value]) => FIGURE.test(value!))
  )
    return [
      { role: 'stats', stats: rows.map(([label, value]) => ({ value: value!, label: label! })) },
    ]
  const items = rows.map(([heading, ...cells]) => ({
    heading: heading!,
    body: cells
      .map((cell, i) => (cell && head![i + 1] ? `${head![i + 1]}: ${cell}` : cell))
      .filter(Boolean)
      .join('\n'),
  }))
  return chunks(items, MAX_CARDS).map((part) => ({
    role: 'content',
    items: part.map((item) => ({ ...item, body: brief(item.body, SHORT_CARD, left) })),
    ...wholeOf(
      part.map(({ body }) => body),
      SHORT_CARD,
      left,
    ),
  }))
}

/** What stands under one heading, as the slides it fills (none when it is empty). */
function blockSlides(blocks: readonly Token[], left: Left): ContentSlide[] {
  const paragraphs: string[] = []
  const bullets: string[] = []
  const notes: string[] = []
  const more: ContentSlide[] = []
  for (const block of blocks) {
    if (block.type === 'list') bullets.push(...bulletsOf(block as Tokens.List, left))
    else if (block.type === 'table') more.push(...tableSlides(block as Tokens.Table, left))
    else if (block.type === 'code')
      (left.whole ? paragraphs : notes).push((block as Tokens.Code).text)
    else if (block.type === 'blockquote') {
      const quote = blockText(block, left)
      if (quote)
        more.push({
          role: 'quote',
          quote: brief(quote, SHORT_BODY, left),
          ...wholeOf([quote], SHORT_BODY, left),
        })
    } else {
      const text = blockText(block, left)
      if (text) paragraphs.push(text)
    }
  }
  const long = wholeOf(bullets, SHORT_BODY, left)
  if (long) notes.push(long.notes)
  let body = paragraphs.join('\n')
  if (body.length > SHORT_BODY && !left.whole) {
    notes.unshift(body)
    bullets.unshift(...paragraphs.map(firstSentence))
    body = ''
  }
  const shown = bullets.map((text) => brief(text, SHORT_BODY, left))
  const fit = Math.floor(SLIDE_TEXT / Math.max(1, ...shown.map((text) => text.length)))
  const own: ContentSlide[] = bullets.length
    ? chunks(shown, left.whole ? shown.length : Math.min(MAX_BULLETS, fit)).map((part) => ({
        role: 'content',
        bullets: part,
      }))
    : body || notes.length
      ? [{ role: 'content' }]
      : []
  if (body) own[0]!.body = body
  if (notes.length) own[0]!.notes = notes.join('\n\n')
  return [...own, ...more]
}

/** A block's whole text, a line for each entry or row. */
function blockText(block: Token, left: Left): string {
  if (block.type === 'list') return bulletsOf(block as Tokens.List, left).join('\n')
  if (block.type === 'table')
    return cellsOf(block as Tokens.Table, left)
      .map((row) => row.join('\t'))
      .join('\n')
  if (block.type === 'blockquote')
    return (block.tokens ?? [])
      .map((inner) => blockText(inner, left))
      .filter(Boolean)
      .join('\n')
  return textOf([block], left)
}

const sectionText = (section: Section, left: Left): string =>
  [
    section.title,
    ...section.blocks.map((block) => blockText(block, left)),
    ...section.children.map((child) => sectionText(child, left)),
  ]
    .filter(Boolean)
    .join('\n')

/** The subsections as cards on their parent's slide, when each is a heading and a short text. */
function cardsOf({ children }: Section): ContentSlide['items'] {
  if (children.length < 2 || children.length > MAX_CARDS) return undefined
  if (children.some((c) => c.children.length || c.blocks.some((b) => !CARD_BLOCKS.has(b.type))))
    return undefined
  const left: Left = { pictures: 0 }
  const items = children.map(({ title, blocks }) => {
    const body = blocks
      .map((block) => blockText(block, left))
      .filter(Boolean)
      .join('\n')
    return { heading: title, ...(body ? { body } : {}) }
  })
  return left.pictures || items.some(({ body }) => body && body.length > SHORT_CARD)
    ? undefined
    : items
}
const TEXT_ONLY = new Set(['role', 'body', 'notes'])
const CARD_BLOCKS = new Set(['paragraph', 'space'])

/** A section's slides; headings below `deepest` are bullets, their text in the notes. */
function sectionSlides(
  section: Section,
  eyebrow: string | undefined,
  deepest: number,
  left: Left,
): ContentSlide[] {
  const slides = blockSlides(section.blocks, left)
  const folded = section.children.some((child) => child.depth > deepest)
  const cards = folded ? undefined : cardsOf(section)
  if (cards) {
    // only a text goes above the cards; a list, a table or a quote keeps its slide
    const plain = Object.keys(slides[0] ?? {}).every((k) => TEXT_ONLY.has(k))
    const intro = slides.length === 1 && plain ? slides.pop() : undefined
    slides.push({ role: 'content', ...intro, items: cards })
  }
  if (folded) {
    const titles = section.children.map((child) => child.title)
    const parts = chunks(titles, MAX_BULLETS).map((bullets): ContentSlide => ({
      role: 'content',
      bullets,
    }))
    parts[0]!.notes = section.children.map((child) => sectionText(child, left)).join('\n\n')
    slides.push(...parts)
  }
  if (!slides.length) slides.push({ role: 'section' })
  return [
    ...slides.map((slide) => ({ ...(eyebrow ? { eyebrow } : {}), title: section.title, ...slide })),
    ...(cards || folded
      ? []
      : section.children.flatMap((child) => sectionSlides(child, section.title, deepest, left))),
  ]
}

/** The document's sections under one root; the only top heading is the root itself. */
function sectionsOf(markdown: string, name: string, left: Left): Section {
  const root: Section = { title: name, depth: 0, blocks: [], children: [] }
  const open = [root]
  // YAML front matter is not text
  const text = markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
  for (const token of new Lexer().lex(text)) {
    if (token.type !== 'heading') {
      if (token.type !== 'space') open.at(-1)!.blocks.push(token)
      continue
    }
    const title = textOf(token.tokens, left).replace(/\s+/g, ' ')
    if (!title) continue
    const depth = (token as Tokens.Heading).depth
    while (open.at(-1)!.depth >= depth) open.pop()
    const section: Section = { title, depth, blocks: [], children: [] }
    open.at(-1)!.children.push(section)
    open.push(section)
  }
  const only = root.children.length === 1 && !root.blocks.length ? root.children[0] : undefined
  return only ?? root
}

/**
 * The slides of a Markdown document (a Word document comes as its Markdown), its one top
 * heading or else `name` the title. Deep headings fold until the slides fit in a deck; null
 * when the main ones alone do not, or when there is no text. `whole`, for a website: every
 * heading and all of its text, however many slides.
 */
export function outlineContent(
  markdown: string,
  name: string,
  whole = false,
): OutlineContent | null {
  const inTitles: Left = { pictures: 0, whole }
  const top = sectionsOf(markdown, name, inTitles)
  if (!top.blocks.length && !top.children.length) return null
  for (let deepest = 6; deepest > 0; deepest--) {
    const left = { ...inTitles }
    const intro = blockSlides(top.blocks, left)
    const cover: ContentSlide = { role: 'title', title: top.title }
    // a short opening text is the cover's subtitle
    const opening = intro[0]
    if (opening?.body && opening.body.length <= SHORT_CARD) {
      cover.subtitle = opening.body
      delete opening.body
      if (!opening.bullets && !opening.notes) intro.shift()
    }
    const slides = [
      cover,
      ...intro.map((slide) => ({ title: top.title, ...slide })),
      ...top.children.flatMap((child) => sectionSlides(child, undefined, deepest, left)),
    ]
    if (whole || slides.length <= MAX_SLIDES) return { slides, pictures: left.pictures }
  }
  return null
}

/** the text sizes tried on a plain slide, the largest that fits kept */
const SCALES = [1.8, 1.5, 1.25, 1]

const bottomOf = (page: Page) => Math.max(0, ...page.elements.map((el) => el.y + el.height))

/** The slides as a plain deck; a template chosen in Slides then keeps their text. */
export function outlineDeck({ slides }: OutlineContent): ArtboardDocument {
  const roles = slideRoles(slides)
  const tried = SCALES.map((k) => contentDeck(slides, roles, DECK_SIZE, 'deck', new Set(), k).pages)
  const pages = slides.map((slide, i) => {
    const page = (tried.find((t) => bottomOf(t[i]!) <= DECK_SIZE.height * 0.94) ?? tried.at(-1)!)[
      i
    ]!
    // an opening or a quote stands in the middle
    if (i === 0 || slide.quote) {
      const top = Math.min(...page.elements.map((el) => el.y))
      const down = Math.max(0, (DECK_SIZE.height - bottomOf(page) - top) / 2)
      for (const el of page.elements) el.y += down
    }
    return page
  })
  fitScriptFonts(pages)
  return { ...createDocument({ name: slides[0]!.title, ...DECK_SIZE }), kind: 'deck', pages }
}
