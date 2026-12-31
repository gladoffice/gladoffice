// SPDX-License-Identifier: Apache-2.0
// Applying a template to a deck and keeping its content (docs/spec/template-semantics.md,
// Keeping content): for each page, the template page that best holds its content,
// filled with it. Pure: the caller commits the pages in one undo step (`putKept`).
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { createText } from '../utils/factory'
import { today } from '../site/standard'
import { clonePageWithNewIds, copyPages } from '../utils/resize'
import { remapPageLinks, forEachElement } from '../utils/pages'
import { isSample, restId, restOf, sampleId } from '../utils/sample'
import { holdsSample, pageContent, plainText, type ContentItem, type PageContent } from './content'
import { assign, overflowCost } from './assign'
import { dropsWhenUnused, fillPage, fillText, slotRooms } from './fill'
import { contentEntries, sameEntries, slotEntries, type EntryCounts } from './entries'
import { estimateMeasurer, type LineMeasurer } from './fit'
import { holdsOwn, pageRoles, type PageRoles, type Slot } from './infer'
import { addRest, isGround } from './rest'

type Size = { width: number; height: number }
type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

interface KeepOptions {
  /** fits text (Pretext in the browser); without it text keeps its full size */
  measurer?: LineMeasurer
  /** redesign this page only (an index into the deck's pages) */
  only?: number
  /** take this template page (an index), not the best fit (One template page) */
  layout?: number
  /** designs, websites and apps, which show no notes: an unused text's backing (a button) goes too */
  spill?: boolean
  /** write_content (docs/spec/template-semantics.md, Nothing is lost): `doc` is written text */
  reflow?: boolean
}

export interface KeepResult {
  /**
   * the redesigned pages, in the deck's order (one with `only`), each followed by the
   * page what had no room on it went to; the whole template for a document of samples
   */
  pages: Page[]
  /** texts moved to the notes, or with `spill` to new pages (write_content) */
  moved: number
  /** pages added for what had no room */
  added: number
  /** the user's drawings, and pictures and objects that found no frame */
  placed: number
  /** shrinking text boxes for the canvas to check */
  fit: string[]
  /** the template page each redesigned page took */
  chosen: number[]
  /**
   * the text that found no slot, per redesigned page: `page` its index in `pages`,
   * `source` the page it came from, `to` where it went (`notes`, or the index in `pages`
   * of the page added for it)
   */
  unplaced: { page: number; source: number; to: 'notes' | number; texts: string[] }[]
  /** template sections left on a page (its index in `pages`) without text, by their sample text */
  emptySections: { page: number; section: string; box: [number, number, number, number] }[]
  /** buttons whose new text no longer fits the template page they linked to: the link went */
  droppedLinks: { page: number; text: string; to: string }[]
}

interface Candidate extends PageRoles {
  page: Page
  index: number
  /** each text slot's room */
  room: (slot: Slot) => number
  entries: EntryCounts
}

/** how well a template page holds a page's content (higher is better) */
function score(
  content: PageContent,
  cand: Candidate,
  at: Record<'index' | 'count' | 'templates' | 'uses', number> &
    Record<'previous' | 'keep' | 'even', boolean>,
): number {
  const { pairs, rest } = assign(content.items, cand.slots, cand.room, at.keep)
  let s = 0
  for (const [item, slot, rank] of pairs) {
    s += (rank === 0 ? 3 : 2) - overflowCost(item, slot, cand.room(slot))
    if (item.kind === 'collection')
      s -= 0.3 * Math.abs(item.items.length - (slot.items?.length ?? 0))
  }
  // text in the notes is out of sight: worse than any shrink and than empty slots
  for (const item of rest) s -= lost(item) ? 8 : 3
  const used = new Set(pairs.map(([, slot]) => slot))
  let empty = 0
  for (const slot of cand.slots) if (!used.has(slot)) empty += dropsWhenUnused(slot) ? 0.5 : 0.25
  s -= Math.min(4, empty)
  // an inferred page role only tips the balance
  if (content.role && content.role === cand.role) s += 1.5
  if (at.index === 0 && cand.index === 0) s += 2
  if (at.count > 1 && at.index === at.count - 1 && cand.index === at.templates - 1) s += 1
  const again = 0.5 * at.uses + (at.previous ? 0.5 : 0)
  // the page made for as many entries stays the better one however often it was taken; the
  // small term lets several such pages go on taking turns
  return at.even ? s + 2 - Math.min(1.5, again) - 0.01 * at.uses : s - again
}

/** text off the page is worse than a picture or an object off it */
const lost = (item: ContentItem) => item.kind === 'text' || item.kind === 'collection'

/** the fewest texts, or characters, with no slot that get a new page of their own (`spill`) */
const SPILL_MIN = 3
const SPILL_CHARS = 300

/** nothing on the page is the user's */
const isUntouched = (page: Page) =>
  !page.elements.some(holdsOwn) &&
  !page.comments?.length &&
  !page.custom?.length &&
  (!page.notes || isSample(page))

/** the template's pages laid out for `size`, with the slots of each */
const candidatesOf = (laid: Page[], size: Size): Candidate[] =>
  laid.map((page, index) => {
    const roles = pageRoles(page, size, 'template', index, laid.length)
    const entries = slotEntries(roles.slots)
    return { page, index, room: slotRooms(roles.slots, page, size), entries, ...roles }
  })

/** page `i`'s content, with what an earlier template had no room for, which comes back first */
function contentAt(doc: Pages, i: number, size: Size) {
  const rests = restOf(doc.pages, i)
  const count = doc.pages.length - rests.length
  const parts = [doc.pages[i]!, ...rests].map((p) => pageContent(p, size, i, count))
  const content: PageContent = { ...parts[0]!, items: parts.flatMap((p) => p.items) }
  return { rests, count, content, things: parts.map((p) => p.things) }
}

/** the pages for this content, best first: those with its own page role before all others */
function rank(
  content: PageContent,
  candidates: Candidate[],
  at: { index: number; count: number; uses: Map<number, number>; previous: number; keep: boolean },
): Candidate[] {
  const entries = contentEntries(content.items)
  return candidates
    .map((cand) => ({
      cand,
      own: Number(content.ownRole && cand.ownRole && cand.role === content.role),
      s: score(content, cand, {
        index: at.index,
        count: at.count,
        templates: candidates.length,
        uses: at.uses.get(cand.index) ?? 0,
        previous: at.previous === cand.index,
        keep: at.keep,
        even: sameEntries(entries, cand.entries),
      }),
    }))
    .sort((a, b) => b.own - a.own || b.s - a.s)
    .map(({ cand }) => cand)
}

/**
 * The template's pages `n` for the content of page `at`, best first; `holds`: each part of the
 * content has a slot there.
 */
export function rankLayouts(
  doc: Pages,
  template: Pages,
  at: number,
): { n: number; holds: boolean }[] {
  const size: Size = { width: doc.width, height: doc.height }
  const { content, count } = contentAt(doc, at, size)
  const same = template.width === size.width && template.height === size.height
  const candidates = candidatesOf(copyPages(template, same ? undefined : size), size)
  const place = { index: at, count, uses: new Map<number, number>(), previous: -1, keep: true }
  return rank(content, candidates, place).map(({ index, slots, room }) => {
    const { pairs, rest } = assign(content.items, slots, room, true)
    return { n: index, holds: pairs.length > 0 && !rest.length }
  })
}

/** Redesign a deck's pages with a template, keeping their content. */
export function keepContent(doc: Pages, template: Pages, opts: KeepOptions = {}): KeepResult {
  const keep = !opts.reflow
  const measurer = opts.measurer ?? estimateMeasurer
  const size: Size = { width: doc.width, height: doc.height }
  const differs = template.width !== doc.width || template.height !== doc.height
  // write_content lays a document out with its own pages too, whose samples are not new ones
  const idOf = 'schema' in template ? undefined : sampleId
  const laid = copyPages(template, differs ? size : undefined, idOf)
  const candidates = candidatesOf(laid, size)
  const old = new Set(doc.pages.map((p) => p.id))
  const uses = new Map<number, number>()
  const firstUse = new Map<string, string>()
  const result: KeepResult = {
    pages: [],
    moved: 0,
    placed: 0,
    added: 0,
    fit: [],
    chosen: [],
    unplaced: [],
    emptySections: [],
    droppedLinks: [],
  }
  if (keep && opts.only === undefined && doc.pages.every(isUntouched))
    return { ...result, pages: laid, chosen: laid.map((_, i) => i) }
  const buttons: { page: number; el: TextElement }[] = []
  let previous = -1
  for (let i = opts.only ?? 0; i < doc.pages.length; i++) {
    const source = doc.pages[i]!
    const { rests, count, content, things } = contentAt(doc, i, size)
    const best =
      (opts.layout !== undefined ? candidates[opts.layout] : undefined) ??
      rank(content, candidates, { index: i, count, uses, previous, keep })[0]!
    uses.set(best.index, (uses.get(best.index) ?? 0) + 1)
    previous = best.index
    if (!firstUse.has(best.page.id)) firstUse.set(best.page.id, source.id)

    const page = clonePageWithNewIds(best.page)
    const roles = pageRoles(page, size, 'template', best.index, laid.length)
    const samples = keep && content.items.some(holdsSample)
    const report = fillPage(page, roles, content.items, size, {
      measurer: opts.measurer,
      backings: opts.spill,
      keep,
      samples,
    })
    const texts = report.rest.map(plainText).filter(Boolean)
    // write_content: a little left-out text makes no page of its own (a page with one line is
    // junk): it is reported as unplaced and kept in the page's notes
    const spilt = opts.spill && (texts.length >= SPILL_MIN || texts.join('').length >= SPILL_CHARS)
    const style = textStyle(best, size)
    const left = keep
      ? report.rest.map((item) => looseElement(item, style))
      : spilt
        ? [createText({ ...style, role: 'body', text: texts.join('\n') })]
        : []
    const kept = things.flat().length + left.filter((el) => el.type !== 'text').length
    // nothing took a slot and no sample stays: the page is the user's things on the new ground
    const bare = keep && !samples && !report.filled && !!(left.length || kept)
    if (bare) {
      const area = { ...size, height: page.height ?? size.height }
      page.elements = page.elements.filter((el) => isGround(el, area))
      delete page.autoLayout
    }
    const inks = best.slots.flatMap(({ el }) => (el.type === 'text' ? [el.color] : []))
    const rest = addRest(page, left, things, size, keep, inks, measurer)
    if (bare && rest) Object.assign(page, rest, { elements: [...page.elements, ...rest.elements] })
    const extra = bare ? null : rest
    if (texts.length && (extra || !keep))
      result.unplaced.push({
        page: result.pages.length,
        source: i,
        to: extra ? result.pages.length + 1 : 'notes',
        texts,
      })
    for (const e of report.empty) result.emptySections.push({ page: result.pages.length, ...e })
    for (const el of report.buttons) buttons.push({ page: result.pages.length, el })
    result.pages.push(redesigned(source, page, content, keep || spilt ? [] : texts))
    if (extra) {
      const id = restId(source.id, { id: '', ...extra })
      const was = rests[0] ?? { background: '', elements: [], advanceAfter: source.advanceAfter }
      const made = redesigned({ ...was, id }, { id, ...extra }, { ...content, ownRole: false }, [])
      result.pages.push({ ...made, ...identity(source, opts.spill) })
      result.added++
    }
    for (const p of rests) firstUse.set(p.id, result.pages.at(-1)!.id)
    if (!keep) result.moved += texts.length
    result.placed += kept
    result.fit.push(...report.fit)
    result.chosen.push(best.index)
    if (opts.only !== undefined) break
    i += rests.length
  }
  // the template's links to its own pages go to the pages made from them, or nowhere
  remapPageLinks(result.pages, new Map(firstUse))
  const ids = new Set([...old, ...result.pages.map((p) => p.id)])
  // a link to an element keeps it only where that page still has it (motion.md, 9.11)
  const elementsOf = new Map<string, Set<string>>()
  for (const page of [...doc.pages, ...result.pages]) {
    const set = new Set<string>()
    forEachElement(page, (el) => set.add(el.id))
    elementsOf.set(page.id, set)
  }
  for (const page of result.pages)
    forEachElement(page, (el) => {
      if (el.link && 'page' in el.link && !ids.has(el.link.page)) delete el.link
      else if (
        el.link &&
        'page' in el.link &&
        el.link.element &&
        !elementsOf.get(el.link.page)?.has(el.link.element)
      ) {
        // a button's `#form` names a section of the written page (docs/spec/ai.md, Button links)
        const to = el.link.page
        const section = sectionNamed(
          result.pages.find((p) => p.id === to),
          el.link.element,
        )
        if (section) el.link.element = section
        else delete el.link.element
      }
    })
  // a button's new text keeps the template's page link only while it names that page
  // ("See the menu" → Menu); "Send order" on a contact page does not go to Menu
  for (const { page, el } of buttons) {
    const to = el.link && 'page' in el.link ? el.link.page : undefined
    const target = to ? doc.pages.find((p) => p.id === to) : undefined
    const names = target && pageNames(target)
    if (
      !names?.length ||
      words(el.text).some((w) => names.some((n) => n.startsWith(w) || w.startsWith(n)))
    )
      continue
    delete el.link
    result.droppedLinks.push({ page, text: el.text, to: pageTitle(target!) ?? target!.role ?? '' })
  }
  return result
}

/** the id of the page's section of this kind (`form`, `cta`), or of the one holding a form */
function sectionNamed(page: Page | undefined, name: string): string | undefined {
  const holdsForm = (el: CanvasElement): boolean =>
    el.type === 'form' || (el.type === 'group' && el.children.some(holdsForm))
  return page?.elements.find(
    (el) =>
      el.type === 'group' &&
      el.role === 'section' &&
      (el.section === name || (name === 'form' && holdsForm(el))),
  )?.id
}

// words of four letters or more: "the", "our" and "see" name no page
const words = (text: string) => text.toLowerCase().match(/\p{L}{4,}/gu) ?? []

/** a written page's title, the first text with the title role */
function pageTitle(page: Page): string | undefined {
  let title: string | undefined
  forEachElement(page, (el) => {
    if (!title && el.type === 'text' && el.role === 'title') title = el.text
  })
  return title
}

/** the words a link to the page may name it by: its title, name and role */
const pageNames = (page: Page) =>
  [pageTitle(page), page.name, page.role].flatMap((t) => (t ? words(t) : []))

/** the style text with no slot takes: the template page's first body text, else its first text */
function textStyle(cand: Candidate, size: Size): Partial<TextElement> {
  const texts = cand.slots.flatMap((s) => (s.el.type === 'text' ? [s] : []))
  const el = (texts.find((s) => s.role === 'body') ?? texts[0])?.el as TextElement | undefined
  if (!el) return { fontSize: Math.round(Math.max(14, size.width / 40)) }
  const { fontFamily, fontSize, fontWeight, italic, color, lineHeight, letterSpacing } = el
  return { fontFamily, fontSize, fontWeight, italic, color, lineHeight, letterSpacing }
}

/** an item with no slot as an element again: a text in `style`, anything else as it was */
function looseElement(item: ContentItem, style: Partial<TextElement>): CanvasElement {
  const { id, name } = item.el!
  const at = { id, name, x: item.box.x, y: item.box.y, role: item.role }
  if (item.kind !== 'text') return { ...item.el!, ...at }
  const el = createText({ ...style, ...at })
  fillText(el, item)
  return el
}

/**
 * the template page as the deck's page: its id, notes, a hand-set transition and
 * background, and the rest stay
 */
function redesigned(source: Page, design: Page, content: PageContent, moved: string[]): Page {
  const notes = [!isSample(source) && source.notes?.trim(), ...moved].filter(Boolean).join('\n\n')
  const role = design.role ?? (content.ownRole ? content.role : undefined)
  // a transition the user set by hand stays; otherwise the template page's wins
  const mine = !!source.custom?.includes('transition')
  const transition = mine ? source.transition : design.transition
  // so does a background (fill and picture) set by hand; a plain copy, the source may be a proxy
  const own = source.custom?.includes('background')
  const { background, backgroundImage } = own
    ? (JSON.parse(
        JSON.stringify({ background: source.background, backgroundImage: source.backgroundImage }),
      ) as Pick<Page, 'background' | 'backgroundImage'>)
    : design
  // the page's Header and Footer boxes (date, footer text, number) stay, in place of the
  // template page's own
  const footers = source.elements.filter((e) => e.type === 'text' && e.footer && !isSample(e))
  const elements = footers.length
    ? [
        ...design.elements.filter((e) => !(e.type === 'text' && e.footer)),
        ...(JSON.parse(JSON.stringify(footers)) as typeof footers),
      ]
    : design.elements
  return {
    id: source.id,
    background,
    elements,
    ...(backgroundImage ? { backgroundImage } : {}),
    ...(design.height !== undefined ? { height: design.height } : {}),
    ...(design.layout ? { layout: design.layout } : {}),
    // the template page's own responsive layout (auto-layout.md): its elements are laid in it
    ...(design.autoLayout ? { autoLayout: design.autoLayout } : {}),
    ...(design.responsive ? { responsive: design.responsive } : {}),
    ...(role ? { role } : {}),
    ...(source.name ? { name: source.name } : {}),
    ...(transition ? { transition } : {}),
    ...(source.custom?.length ? { custom: source.custom } : {}),
    ...(source.advanceAfter !== undefined ? { advanceAfter: source.advanceAfter } : {}),
    ...(source.comments ? { comments: source.comments } : {}),
    ...(notes ? { notes } : {}),
    ...identity(source),
  }
}

/**
 * what a page made from `source` keeps of it: the redesigned page stays a website post (its
 * role and `post`, the draft flag too; website-app.md, Posts) and a hidden page stays
 * hidden. The page its left-out text spills onto (`spill`) is kept out of the export as a
 * draft when the source is a draft or hidden (`hidden` is a slide's, skipped only in a
 * deck's show and export; design-slides-more.md, Schema 3); a published post's spill page is
 * a plain page, so blog lists never show the post twice
 */
function identity(source: Page, spill = false): Partial<Page> {
  const hidden = source.hidden ? { hidden: true } : {}
  if (!spill)
    return { ...(source.post ? { role: source.role, post: { ...source.post } } : {}), ...hidden }
  if (!source.post?.draft && !source.hidden) return {}
  return {
    role: 'article',
    post: { ...(source.post ?? { date: today() }), draft: true, slug: '' },
    ...hidden,
  }
}
