// SPDX-License-Identifier: Apache-2.0
// One page of a template (docs/spec/template-semantics.md, Keeping content, One template
// page): added with its sample content after a page (or in place of an empty one), or its
// layout taken by one page that keeps its content. Pure: the editor, the agent's
// `template_page` and the CLI's `design apply-template --template-page` commit the result
// in one undo step.
import type { ArtboardDocument, Page } from '../types'
import { resolveKind } from '../export/html/kind'
import { copyPages } from '../utils/resize'
import { docKindFor, forEachElement, kindFamily, remapPageLinks, replacePage } from '../utils/pages'
import { isEmptyPage } from '../utils/empty-page'
import { sampleId } from '../utils/sample'
import { putKept } from '../utils/take-template'
import { inlineTemplatePage } from '../utils/inlineImages'
import { isGenerated } from '../site/standard'
import { keepContent, rankLayouts, type KeepResult } from './apply'
import type { LineMeasurer } from './fit'

type Pages = Pick<ArtboardDocument, 'width' | 'height' | 'pages'>

/** `n` is a page of the template (an index), else an error message naming the range */
export function templatePageError(template: Pages, n: number): string | null {
  return Number.isInteger(n) && n >= 0 && n < template.pages.length
    ? null
    : `the template has pages 1 to ${template.pages.length}`
}

/**
 * Add page `n` of the template, with its sample content and fresh ids, laid out for the
 * document's size, after page `at`; an empty page `at` is replaced unless `replaceEmpty` is
 * false (the New slide menu always adds). Mutates `doc`; answers the index of the new page
 * and whether it replaced one.
 */
export function addTemplatePage(
  doc: ArtboardDocument,
  template: Pages,
  n: number,
  at: number,
  replaceEmpty = true,
): { index: number; replaced: boolean } {
  const differs = template.width !== doc.width || template.height !== doc.height
  const [page] = copyPages(
    { width: template.width, height: template.height, pages: [template.pages[n]!] },
    differs ? { width: doc.width, height: doc.height } : undefined,
    sampleId,
  )
  linkToDocument(page!, template, doc)
  const replaced = replaceEmpty && isEmptyPage(doc, doc.pages[at]!)
  // the page keeps its own id, which says that its notes are samples (utils/sample.ts)
  if (replaced) {
    const { id } = doc.pages[at]!
    replacePage(doc, at, [page!])
    remapPageLinks(doc.pages, new Map([[id, page!.id]]))
  } else doc.pages.splice(at + 1, 0, page!)
  return { index: replaced ? at : at + 1, replaced }
}

/**
 * The copied page's links to the template's other pages go to the document's page of the
 * same name (a site made from this template keeps its page names); a link with no such page
 * is dropped rather than left pointing nowhere. Links to the page itself were remapped by
 * the copy.
 */
function linkToDocument(page: Page, template: Pages, doc: ArtboardDocument): void {
  const own = new Set([page.id, ...doc.pages.map((p) => p.id)])
  forEachElement(page, (el) => {
    if (!el.link || !('page' in el.link) || own.has(el.link.page)) return
    const target = el.link.page
    const name = template.pages.find((p) => p.id === target)?.name
    const to = name ? doc.pages.find((p) => p.name === name) : undefined
    if (to) el.link = { page: to.id }
    else delete el.link
  })
}

interface PageCall {
  templatePage?: unknown
  page?: unknown
  layout?: unknown
}

/** the call with its template page: for `layout` without one, the one that holds the content best */
function withPage(doc: ArtboardDocument, template: Pages, input: PageCall, current: number) {
  const at = Number(input.page ?? current)
  return input.templatePage === undefined && input.layout === true && doc.pages[at]
    ? { ...input, templatePage: rankLayouts(doc, template, at)[0]!.n + 1 }
    : input
}

/** what the agent's and the CLI's one-page call does, before it is committed */
export interface TemplatePageStep {
  /** the page shown afterwards */
  index: number
  /** the call's answer: what was done */
  report: Record<string, unknown>
  /** text boxes to check for fit (Use this layout) */
  fit: string[]
  /** what keeping the content did (Use this layout) */
  kept?: KeepResult
  /** commits the step on the document (an immer draft or a plain copy) */
  apply: (doc: ArtboardDocument) => void
}

/**
 * The agent's `apply_template` with `templatePage` and the CLI's `design apply-template
 * --template-page` (docs/spec/agent-editors.md, One template page): page `templatePage`
 * (from 1) of the template added after page `page` (an index; `current` when not given;
 * an empty page is replaced), or with `layout` that page's layout on page `page`, keeping
 * its content; `layout` without `templatePage` takes the page that holds the content best. An
 * error message instead when the call cannot be done.
 */
export function templatePageStep(
  doc: ArtboardDocument,
  template: Pages & { category?: string },
  input: PageCall,
  current: number,
  measurer?: LineMeasurer,
): TemplatePageStep | { error: string } {
  const at = input.page === undefined ? current : Number(input.page)
  if (!Number.isInteger(at) || !doc.pages[at])
    return { error: `page out of range (0-${doc.pages.length - 1})` }
  const n = Number(withPage(doc, template, input, current).templatePage) - 1
  const pageError = templatePageError(template, n)
  if (pageError) return { error: `templatePage: ${pageError}` }
  if (input.layout !== true) {
    const answer = (replaced: boolean) => ({
      index: replaced ? at : at + 1,
      report: {
        applied: true,
        added: replaced ? 'replaced' : 'after',
        page: replaced ? at : at + 1,
      },
    })
    const step: TemplatePageStep = {
      ...answer(isEmptyPage(doc, doc.pages[at]!)),
      fit: [],
      // the answer and the page shown follow what was done, not what was planned
      apply: (d) => {
        const done = answer(addTemplatePage(d, template, n, at).replaced)
        step.index = done.index
        step.report = { ...step.report, ...done.report }
      },
    }
    return step
  }
  const kind = resolveKind(doc)
  if (template.category && kindFamily(docKindFor(template.category)) !== kindFamily(kind))
    return { error: `layout needs a template of the document's kind (${kind})` }
  if (isGenerated(doc.pages[at]!))
    return { error: `page ${at} is a generated page: convert it to an ordinary page first` }
  const kept = layoutPage(doc, template, n, at, measurer)
  if (!kept) return { error: 'a video takes a template whole: leave out layout' }
  return {
    index: at,
    report: {
      applied: true,
      layout: true,
      templatePage: n + 1,
      page: at,
      moved: kept.moved,
      added: kept.added,
      placed: kept.placed,
    },
    fit: kept.fit,
    kept,
    apply: (d) => putKept(d, kept.pages, at),
  }
}

/**
 * `templatePageStep` with the text measured as `fit` measures it (the editor's fonts, or the
 * CLI's estimate): `fit` runs the step twice at most, as `keepFitted` does. Null when `fit`
 * gives up (Slide Master view opened meanwhile); undefined when the call names no
 * `templatePage` (the whole template is applied), an error when it names `page` alone (never a
 * silent whole-template apply).
 */
export async function fittedTemplatePageStep(
  doc: () => ArtboardDocument,
  template: Pages & { category?: string },
  input: PageCall,
  current: number,
  fit: (run: (measurer?: LineMeasurer) => KeepResult | null) => Promise<KeepResult | null>,
): Promise<TemplatePageStep | { error: string } | null | undefined> {
  if (input.templatePage === undefined && input.layout !== true)
    return input.page !== undefined ? { error: 'page needs templatePage or layout' } : undefined
  input = withPage(doc(), template, input, current)
  // the page's pictures inlined, as the editor's Add this page inlines them: the document
  // keeps them as data, which a saved file keeps; one that did not load is named in the
  // answer (a saved file would lose it), never a silent success
  let missing: string[] = []
  template = await inlineTemplatePage(template, Number(input.templatePage) - 1, fetch, (urls) => {
    missing = urls
  })
  const named = (step: TemplatePageStep | { error: string }) => {
    if (missing.length && 'report' in step) step.report.missingPictures = missing
    return step
  }
  let step = named(templatePageStep(doc(), template, input, current))
  if ('error' in step || !step.kept) return step
  const kept = await fit((measurer) => {
    step = named(templatePageStep(doc(), template, input, current, measurer))
    return 'error' in step ? null : (step.kept ?? null)
  })
  return kept ? step : null
}

/**
 * The one guard of every one-page redesign, the editor's buttons (Use this layout, Apply to
 * this page) and the agent's and CLI's call alike: no such page, a video (which takes a
 * template whole), or a generated standard page, which is edited only once converted
 * (website-app.md, Standard pages).
 */
export function layoutRefused(doc: ArtboardDocument, at: number): boolean {
  const page = doc.pages[at]
  return !page || resolveKind(doc) === 'video' || isGenerated(page)
}

/**
 * Page `at` in the layout of template page `n`, keeping its content (Keeping content,
 * Filling): the redesigned page, followed in a design, website or app by the page its text
 * with no slot went to. Null in a video, which keeps no content.
 */
export function layoutPage(
  doc: ArtboardDocument,
  template: Pages,
  n: number,
  at: number,
  measurer?: LineMeasurer,
): KeepResult | null {
  if (layoutRefused(doc, at)) return null
  const kind = resolveKind(doc)
  return keepContent(doc, template, {
    only: at,
    layout: n,
    spill: kind !== 'deck',
    ...(measurer ? { measurer } : {}),
  })
}
