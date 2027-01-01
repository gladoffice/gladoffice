// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ArtboardDocument, CanvasElement, DocKind, Page } from '../types'
import { resolveKind } from '../export/html/kind'
import { LIMITS } from '../export/glad-limits'
import { keepSections } from '../sections/sections'
import { isVideoCategory } from '@gladoffice/platform/video-categories'

/** a deck's page px an inch: a slide px is 6350 EMU (PowerPoint's), an inch 914400 */
const PX_PER_INCH = 144

/** CSS px an inch: designs, websites, apps and videos are drawn in CSS px */
const CSS_PX_PER_INCH = 96

/**
 * A document's page px to the inch, for the PDF export and printed sheets (docs/spec/
 * editors/design.md, PDF and print page size): a deck's are PowerPoint's (144), so its
 * pages match its PPTX; every other kind's the CSS inch (96), so A4 exports as A4.
 */
export function pxPerInch(
  doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>,
): number {
  return resolveKind(doc as ArtboardDocument) === 'deck' ? PX_PER_INCH : CSS_PX_PER_INCH
}

/** a page's height: its own override, else the document's */
export function pageHeight(doc: { height: number }, page: Page | undefined): number {
  return page?.height ?? doc.height
}

/** Size factor for defaults (type size, shape size, effects) relative to a 1080px design */
export function designScaleOf(doc: { width: number; height: number }): number {
  return Math.min(3, Math.max(0.35, Math.min(doc.width, doc.height) / 1080))
}

/** a deck's slide taller than wide: read on a phone, or shown about as narrow on a laptop */
export const isPortraitSlide = (
  doc: { kind?: DocKind; width: number; height: number },
  page?: Page,
): boolean => doc.kind === 'deck' && pageHeight(doc, page) > doc.width

/** Text and spacing made for a 1920 px wide slide, on a slide of this size: a portrait one is read
 * on a phone, so its text is larger for its width (body from 36 px at 1080, labels from 28). */
export const slideScale = ({ width, height }: { width: number; height: number }): number =>
  height > width ? width / 900 : width / 1920

/**
 * The factor from a document's px to the CSS px WCAG reads a text size in (a laptop screen):
 * a deck's slide shown 1280 px wide (400 px a portrait one), a design or video at its design
 * scale, a website or app as it is. The design critic and stylepick's contrast rules (stylepick.md 5.10) read sizes so.
 */
export function wcagScale(
  doc: { kind?: DocKind; width: number; height: number },
  page?: Page,
): number {
  const kind = doc.kind ?? 'design'
  if (kind === 'deck') return (isPortraitSlide(doc, page) ? 400 : 1280) / doc.width
  if (kind === 'design' || kind === 'video') return 1 / designScaleOf(doc)
  return 1
}

/** document kind for a template category */
export function docKindFor(category: string): DocKind {
  if (category === 'presentation') return 'deck'
  if (category === 'website') return 'site'
  if (category === 'mobile-app') return 'app'
  if (isVideoCategory(category)) return 'video'
  return 'design'
}

/** a video shares its templates and content rules with a design (docs/spec/video.md, 1) */
export const kindFamily = (kind: DocKind): DocKind => (kind === 'video' ? 'design' : kind)

/** whether a search for templates of `kind` finds this category: the video categories
 * belong to kind `video` alone (docs/spec/video.md, 1) */
export const categoryOfKind = (category: string, kind: DocKind): boolean =>
  docKindFor(category) === kind

function visit(els: CanvasElement[], fn: (el: CanvasElement) => void) {
  for (const el of els) {
    fn(el)
    if (el.type === 'group') visit(el.children, fn)
  }
}

/**
 * point page links at new page ids (after re-iding pages), in place; a link to an element
 * of a page (docs/spec/motion.md, 9.11) follows that page's new element ids
 * (`elementIds`: old page id → old element id → new element id)
 */
export function remapPageLinks(
  pages: Page[],
  idMap: Map<string, string>,
  elementIds?: Map<string, Map<string, string>>,
): void {
  for (const p of pages)
    visit(p.elements, (el) => {
      const texts =
        el.type === 'text'
          ? [el.paragraphs]
          : el.type === 'table'
            ? el.rows.flatMap((row) => row.cells.map((c) => c.paragraphs))
            : []
      for (const run of texts.flatMap((ps) => ps ?? []).flatMap((para) => para.runs)) {
        const to = run.href?.startsWith('page:') ? idMap.get(run.href.slice(5)) : undefined
        if (to) run.href = `page:${to}`
      }
      if (el.link && 'page' in el.link) {
        const { page, element } = el.link
        const to = idMap.get(page)
        if (!to) return
        el.link = { ...el.link, page: to }
        if (element) el.link.element = elementIds?.get(page)?.get(element) ?? element
      }
    })
}

/** a page's sticky call to action (`responsive.*.ctaBar`) following its elements' new ids, in place */
export function remapCtaBar(page: Page, ids: Map<string, string>): void {
  for (const o of Object.values(page.responsive ?? {}))
    if (o?.ctaBar) o.ctaBar = ids.get(o.ctaBar) ?? o.ctaBar
}

/**
 * Connector ends, a SmartArt's parts and effects synced or linked to, or started by a click on, an element that got a new id follow it (`ids`: old id → new
 * id), in place; one outside `ids` stays (docs/spec/motion.md, 9.7 Sync;
 * custom-motion-extras.md, 12.10)
 */
export function remapSync(els: CanvasElement[], ids: Map<string, string>): void {
  visit(els, (el) => {
    if (el.type === 'group' && el.diagramParts)
      el.diagramParts = Object.fromEntries(
        Object.entries(el.diagramParts).map(([child, node]) => [ids.get(child) ?? child, node]),
      )
    if (el.type === 'line' && el.connector)
      for (const end of [el.connector.start, el.connector.end])
        if (end) end.id = ids.get(end.id) ?? end.id
    for (const a of [el.animation, ...(el.animations ?? [])]) {
      if (a?.sync !== undefined && ids.has(a.sync)) a.sync = ids.get(a.sync)
      if (a?.clickOn !== undefined && ids.has(a.clickOn)) a.clickOn = ids.get(a.clickOn)
      if (typeof a?.params?.link === 'string') a.params.link = remapLink(a.params.link, ids)
    }
  })
}

/** `{ field: { from: "id.field", … } }` as JSON text (animation/effects/keyframes-link.ts) */
function remapLink(link: string, ids: Map<string, string>): string {
  let fields: unknown
  try {
    fields = JSON.parse(link)
  } catch {
    return link
  }
  if (!fields || typeof fields !== 'object') return link
  let moved = false
  for (const spec of Object.values(fields) as { from?: unknown }[]) {
    if (typeof spec?.from !== 'string') continue
    const at = spec.from.lastIndexOf('.')
    const to = ids.get(spec.from.slice(0, at))
    if (at > 0 && to) {
      spec.from = to + spec.from.slice(at)
      moved = true
    }
  }
  return moved ? JSON.stringify(fields) : link
}

/** Find an element by id anywhere in a page (including inside groups) */
export function findElement(page: Page, id: string): CanvasElement | undefined {
  const visit = (els: CanvasElement[]): CanvasElement | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  return visit(page.elements)
}

/** every element of a page, including group children */
export function forEachElement(page: Page, fn: (el: CanvasElement) => void): void {
  visit(page.elements, fn)
}

/** Visit each page, then each master or layout, with groups before their children. */
export function forEachDocumentElement(
  doc: ArtboardDocument,
  fn: (el: CanvasElement) => void,
): void {
  for (const page of doc.pages) forEachElement(page, fn)
  for (const master of doc.masters ?? []) forEachElement(master.page, fn)
}

/**
 * The page a presentation turns to from `from` in direction `dir`: hidden slides are
 * skipped. `from` itself when no shown page lies that way. With a custom show's `order`
 * (page indices), only its slides, in its order; from a page outside it, its first or
 * last slide.
 */
export function stepShown(pages: Page[], from: number, dir: 1 | -1, order?: number[]): number {
  if (order) {
    const at = order.indexOf(from)
    const start = at >= 0 ? at + dir : dir > 0 ? 0 : order.length - 1
    for (let k = start; k >= 0 && k < order.length; k += dir)
      if (!pages[order[k]!]?.hidden) return order[k]!
    return from
  }
  for (let i = from + dir; i >= 0 && i < pages.length; i += dir) if (!pages[i]!.hidden) return i
  return from
}

/**
 * The slide a custom show opens on: its first one not hidden, or its first when all are
 * hidden; undefined without a custom show
 */
export function showStart(pages: Page[], order: number[] | undefined): number | undefined {
  if (!order) return undefined
  const first = stepShown(pages, -1, 1, order)
  return first >= 0 ? first : order[0]
}

/**
 * Home (`dir` 1) or End (-1) in a show: its first or last shown slide; `at`, the slide on
 * show, when it has none (a custom show of hidden slides only), never a slide outside it.
 */
export function showEnd(pages: Page[], dir: 1 | -1, at: number, order?: number[]): number {
  const to = stepShown(pages, dir > 0 ? -1 : pages.length, dir, order)
  return to >= 0 && to < pages.length ? to : at
}

/**
 * The slide Next turns to in a show: `stepShown` forward, and from the last slide the
 * first again when the show loops until Esc (design-slide-tools.md, Present button and
 * its menu). `from` itself at the end of a show that does not loop, and when no other slide
 * is shown (one slide, or a custom show whose other slides are hidden).
 */
export function nextShown(pages: Page[], from: number, loop: boolean, order?: number[]): number {
  const next = stepShown(pages, from, 1, order)
  if (next !== from || !loop) return next
  const first = stepShown(pages, -1, 1, order)
  return first < 0 ? from : first
}

/** Loop until Esc on or off (a deck's `show.loop`; an empty `show` is left out). */
export function setShowLoop(doc: ArtboardDocument, loop: boolean): void {
  const show = { ...doc.show }
  if (loop) show.loop = true
  else delete show.loop
  if (Object.keys(show).length) doc.show = show
  else delete doc.show
}

/** PowerPoint's H in a show: the slide after `from` (in the show's order) when it is hidden, else null. */
export function hiddenNext(pages: Page[], from: number, order?: number[]): number | null {
  const next = order ? order[order.indexOf(from) + 1] : from + 1
  return next !== undefined && pages[next]?.hidden ? next : null
}

/** Replace a template slide and keep its place in sections and custom shows. */
export function replacePage(doc: ArtboardDocument, index: number, pages: Page[]): string[] {
  const previous = doc.pages[index]!.id
  if (!pages.length) keepSections(doc, new Set([previous]))
  doc.pages.splice(index, 1, ...pages)
  for (const section of doc.sections ?? [])
    if (section.start === previous) section.start = pages[0]!.id
  const ids = pages.map((page) => page.id)
  for (const show of doc.customShows ?? [])
    if (show.pages.includes(previous))
      show.pages = show.pages.flatMap((id) => (id === previous ? ids : [id]))
  return ids
}

/** A custom show's slides as page indices, each once, in its order (undefined: no such show). */
export function showOrder(
  doc: Pick<ArtboardDocument, 'pages' | 'customShows'>,
  id: string | null,
): number[] | undefined {
  const show = id ? doc.customShows?.find((s) => s.id === id) : undefined
  if (!show) return undefined
  const index = new Map(doc.pages.map((p, i) => [p.id, i]))
  return [...new Set(show.pages.flatMap((p) => (index.has(p) ? [index.get(p)!] : [])))]
}

/** the height of a page that holds content down to `bottom`, or the tallest a file keeps */
export const pageHeightTo = (bottom: number): number =>
  Math.min(Math.ceil(bottom), LIMITS.pageHeight)

/**
 * A website's fixed page grows to hold what is placed below its end (a page laid out
 * automatically grows by itself): there is no op to set a page's height, so a site built
 * element by element on a blank page ran off its 1024 px. Every design_apply batch ends with
 * it: the app's AI, the bridge and the CLI's `design apply` (docs/spec/agent-editors.md).
 */
export function growSitePages(doc: ArtboardDocument): void {
  if (resolveKind(doc) !== 'site') return
  for (const page of doc.pages) {
    if (page.autoLayout || !page.elements.length) continue
    const bottom = Math.max(...page.elements.map((el) => el.y + el.height))
    if (pageHeightTo(bottom) > pageHeight(doc, page)) page.height = pageHeightTo(bottom)
  }
}

/** the list holding element `id` (the page's or a group's) and its index there */
export function findContainer(
  page: Page,
  id: string,
): { list: CanvasElement[]; index: number } | undefined {
  const visit = (list: CanvasElement[]): { list: CanvasElement[]; index: number } | undefined => {
    for (let i = 0; i < list.length; i++) {
      const el = list[i]
      if (el.id === id) return { list, index: i }
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  return visit(page.elements)
}
