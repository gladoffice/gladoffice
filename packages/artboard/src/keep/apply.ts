// SPDX-License-Identifier: Apache-2.0
// Applying a template to a deck and keeping its content (docs/spec/template-semantics.md,
// Keeping content): for each page, the template page that best holds its content,
// filled with it. Pure: the caller commits the pages in one undo step.
import type { ArtboardDocument, Page } from '../types'
import { clonePageWithNewIds, copyPages } from '../utils/resize'
import { remapPageLinks, forEachElement } from '../utils/pages'
import { pageContent, type ContentItem, type PageContent } from './content'
import { assign, dropsWhenUnused, fillPage, overflowCost, slotRooms } from './fill'
import type { LineMeasurer } from './fit'
import { pageRoles, type PageRoles, type Slot } from './infer'

export { loadTextFonts, pretextMeasurer } from './fit'

type Size = { width: number; height: number }
type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

export interface KeepOptions {
  /** fits text (Pretext in the browser); without it text keeps its full size */
  measurer?: LineMeasurer
  /** redesign this page only (an index into the deck's pages) */
  only?: number
}

export interface KeepResult {
  /** the redesigned pages, in the deck's order (one with `only`) */
  pages: Page[]
  /** content items moved to the notes */
  moved: number
  /** pictures and objects that found no frame and kept their size */
  placed: number
  /** shrinking text boxes for the canvas to check */
  fit: string[]
  /** the template page each redesigned page took */
  chosen: number[]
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
  const result: KeepResult = { pages: [], moved: 0, placed: 0, fit: [], chosen: [] }
  let previous = -1
  for (const i of indices) {
    const source = doc.pages[i]!
    const content = pageContent(source, size, i, doc.pages.length)
    // a page role of the page's own picks the template pages with the same own role
    const same = content.ownRole
      ? candidates.filter((c) => c.ownRole && c.role === content.role)
      : []
    const pool = same.length ? same : candidates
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
    const report = fillPage(page, roles.slots, content.items, size, opts.measurer)
    result.pages.push(redesigned(source, page, report.notes, content))
    result.moved += report.notes.length
    result.placed += report.placed.length
    result.fit.push(...report.fit)
    result.chosen.push(best.index)
  }
  // the template's links to its own pages go to the pages made from them, or nowhere
  remapPageLinks(result.pages, new Map(firstUse))
  const ids = new Set([...doc.pages.map((p) => p.id), ...result.pages.map((p) => p.id)])
  for (const page of result.pages)
    forEachElement(page, (el) => {
      if (el.link && 'page' in el.link && !ids.has(el.link.page)) delete el.link
    })
  return result
}

/** the template page as the deck's page: its id, notes, transition and the rest stay */
function redesigned(source: Page, design: Page, moved: string[], content: PageContent): Page {
  const notes = [source.notes?.trim(), ...moved].filter(Boolean).join('\n\n')
  const role = design.role ?? (content.ownRole ? content.role : undefined)
  return {
    id: source.id,
    background: design.background,
    elements: design.elements,
    ...(design.backgroundImage ? { backgroundImage: design.backgroundImage } : {}),
    ...(design.height !== undefined ? { height: design.height } : {}),
    ...(design.layout ? { layout: design.layout } : {}),
    ...(role ? { role } : {}),
    ...(source.name ? { name: source.name } : {}),
    ...(source.transition ? { transition: source.transition } : {}),
    ...(source.advanceAfter !== undefined ? { advanceAfter: source.advanceAfter } : {}),
    ...(source.comments ? { comments: source.comments } : {}),
    ...(source.hidden ? { hidden: true } : {}),
    ...(notes ? { notes } : {}),
  }
}
