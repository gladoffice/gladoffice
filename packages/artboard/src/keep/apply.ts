// SPDX-License-Identifier: Apache-2.0
// Applying a template to a deck and keeping its content (docs/spec/template-semantics.md,
// Keeping content): for each page, the template page that best holds its content,
// filled with it. Pure: the caller commits the pages in one undo step.
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { createText } from '../utils/factory'
import { uid } from '../utils/id'
import { today } from '../site/standard'
import { clonePageWithNewIds, copyPages } from '../utils/resize'
import { remapPageLinks, forEachElement } from '../utils/pages'
import { pageContent, type ContentItem, type PageContent } from './content'
import { assign, dropsWhenUnused, fillPage, overflowCost, slotRooms } from './fill'
import { estimateMeasurer, shrinkStep, textHeight, type LineMeasurer } from './fit'
import { pageRoles, type PageRoles, type Slot } from './infer'

type Size = { width: number; height: number }
type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

interface KeepOptions {
  /** fits text (Pretext in the browser); without it text keeps its full size */
  measurer?: LineMeasurer
  /** redesign this page only (an index into the deck's pages) */
  only?: number
  /** take this template page (an index), not the best fit (One template page) */
  layout?: number
  /**
   * designs, websites and apps, which show no notes: text with no slot goes to a new
   * page after its page instead of the notes, and an unused text's backing shape (a
   * button) goes with it
   */
  spill?: boolean
  /** a text that does not fit grows upward into free space before it shrinks (write_content) */
  reflow?: boolean
}

export interface KeepResult {
  /**
   * the redesigned pages, in the deck's order (one with `only`), each followed by the
   * page its text with no slot went to, with `spill`
   */
  pages: Page[]
  /** content items moved to the notes (or, with `spill`, to new pages) */
  moved: number
  /** pages added for text with no slot (`spill`) */
  added: number
  /** pictures and objects that found no frame and kept their size */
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
}

/** how well a template page holds a page's content (higher is better) */
function score(
  content: PageContent,
  cand: Candidate,
  at: { index: number; count: number; templates: number; uses: number; previous: boolean },
): number {
  const { pairs, rest } = assign(content.items, cand.slots, cand.room)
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
  return s - 0.5 * at.uses - (at.previous ? 0.5 : 0)
}

/** text goes to the notes; pictures and objects at least stay on the page */
const lost = (item: ContentItem) => item.kind === 'text' || item.kind === 'collection'

/** the fewest texts, or characters, with no slot that get a new page of their own (`spill`) */
const SPILL_MIN = 3
const SPILL_CHARS = 300

/** Redesign a deck's pages with a template, keeping their content. */
export function keepContent(doc: Pages, template: Pages, opts: KeepOptions = {}): KeepResult {
  const size: Size = { width: doc.width, height: doc.height }
  const differs = template.width !== doc.width || template.height !== doc.height
  const laid = copyPages(template, differs ? size : undefined)
  const candidates: Candidate[] = laid.map((page, index) => {
    const roles = pageRoles(page, size, 'template', index, laid.length)
    return { page, index, room: slotRooms(roles.slots, page, size), ...roles }
  })
  const indices = opts.only !== undefined ? [opts.only] : doc.pages.map((_, i) => i)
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
  const buttons: { page: number; el: TextElement }[] = []
  let previous = -1
  for (const i of indices) {
    const source = doc.pages[i]!
    const content = pageContent(source, size, i, doc.pages.length)
    // a page role of the page's own picks the template pages with the same own role
    const same = content.ownRole
      ? candidates.filter((c) => c.ownRole && c.role === content.role)
      : []
    const chosen = opts.layout !== undefined ? candidates[opts.layout] : undefined
    const pool = chosen ? [chosen] : same.length ? same : candidates
    let best = pool[0]!
    let bestScore = -Infinity
    for (const cand of pool) {
      const s = score(content, cand, {
        index: i,
        count: doc.pages.length,
        templates: laid.length,
        uses: uses.get(cand.index) ?? 0,
        previous: previous === cand.index,
      })
      if (s > bestScore) [best, bestScore] = [cand, s]
    }
    uses.set(best.index, (uses.get(best.index) ?? 0) + 1)
    previous = best.index
    if (!firstUse.has(best.page.id)) firstUse.set(best.page.id, source.id)

    const page = clonePageWithNewIds(best.page)
    const roles = pageRoles(page, size, 'template', best.index, laid.length)
    const report = fillPage(
      page,
      roles.slots,
      content.items,
      size,
      opts.measurer,
      opts.spill,
      roles.copies,
      opts.reflow,
    )
    // a little left-out text makes no page of its own (a page with one line is junk): it
    // is reported as unplaced and kept in the page's notes
    const spilt =
      opts.spill &&
      (report.notes.length >= SPILL_MIN || report.notes.join('').length >= SPILL_CHARS)
    if (report.notes.length)
      result.unplaced.push({
        page: result.pages.length,
        source: i,
        to: spilt ? result.pages.length + 1 : 'notes',
        texts: report.notes,
      })
    for (const e of report.empty) result.emptySections.push({ page: result.pages.length, ...e })
    for (const el of report.buttons) buttons.push({ page: result.pages.length, el })
    result.pages.push(redesigned(source, page, spilt ? [] : report.notes, content))
    if (spilt) {
      const more = spillPage(best, report.notes, size, opts.measurer ?? estimateMeasurer)
      result.pages.push({ ...more.page, ...identity(source, true) })
      if (more.fit) result.fit.push(more.fit)
      result.added++
    }
    result.moved += report.notes.length
    result.placed += report.placed.length
    result.fit.push(...report.fit)
    result.chosen.push(best.index)
  }
  // the template's links to its own pages go to the pages made from them, or nowhere
  remapPageLinks(result.pages, new Map(firstUse))
  const ids = new Set([...doc.pages.map((p) => p.id), ...result.pages.map((p) => p.id)])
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
function spillStyle(cand: Candidate): Partial<TextElement> {
  const texts = cand.slots.flatMap((s) => (s.el.type === 'text' ? [s] : []))
  const el = (texts.find((s) => s.role === 'body') ?? texts[0])?.el as TextElement | undefined
  if (!el) return {}
  const { fontFamily, fontSize, fontWeight, italic, color, lineHeight, letterSpacing } = el
  return { fontFamily, fontSize, fontWeight, italic, color, lineHeight, letterSpacing }
}

/**
 * Text with no slot on a page of its own (docs/spec/template-semantics.md, Nothing is
 * lost): the template page's background, one box inside a 6 % margin; a long page grows
 * from the window height to hold it, a fixed one keeps its size and the box shrinks.
 */
function spillPage(
  cand: Candidate,
  texts: string[],
  size: Size,
  measurer: LineMeasurer,
): { page: Page; fit?: string } {
  const margin = Math.round(size.width * 0.06)
  const el = createText({
    fontSize: Math.round(Math.max(14, size.width / 40)),
    ...spillStyle(cand),
    text: texts.join('\n'),
    x: margin,
    y: margin,
    width: size.width - 2 * margin,
    align: 'left',
  })
  const page: Page = { id: uid(), background: cand.page.background, elements: [el] }
  const full = Math.ceil(textHeight(el, measurer))
  el.height = full
  if (cand.page.height !== undefined) {
    page.height = Math.max(size.height, full + 2 * margin)
    return { page }
  }
  const room = size.height - 2 * margin
  if (full <= room) return { page }
  el.autoHeight = false
  el.height = room
  el.autofit = 'shrink'
  const step = shrinkStep(el, room, measurer)
  if (step) {
    el.fontScale = step.fontScale
    if (step.lnSpcReduction) el.lnSpcReduction = step.lnSpcReduction
  }
  return { page, fit: el.id }
}

/**
 * the template page as the deck's page: its id, notes, a hand-set transition and
 * background, and the rest stay
 */
function redesigned(source: Page, design: Page, moved: string[], content: PageContent): Page {
  const notes = [source.notes?.trim(), ...moved].filter(Boolean).join('\n\n')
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
  const footers = source.elements.filter((e) => e.type === 'text' && e.footer)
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
    post: { ...(source.post ?? { date: today() }), draft: true },
    ...hidden,
  }
}
