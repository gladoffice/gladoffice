// SPDX-License-Identifier: Apache-2.0
// Taking a template whole, and whether a design holds the user's content: shared by the
// Templates panel, the agent's apply_template and the CLI (docs/spec/ai.md).
import { resolveKind } from '../export/html/kind'
import type { ArtboardDocument, CanvasElement, Page, Template } from '../types'
import { takeTemplateSound } from './template-sound'
import { docKindFor, kindFamily, remapPageLinks, replacePage } from './pages'
import { copyPages } from './resize'
import { restOf, sampleId } from './sample'
import { rekeyFlyThrough } from '../fly-through/sanitize'

/** the template as `doc` takes it: in a video each slide of a presentation is a scene (video.md, 1);
 * `whole`: not only one page of it */
export const templateFor = async (
  doc: Pick<ArtboardDocument, 'kind'>,
  template: Template,
  whole = true,
): Promise<Template> =>
  doc.kind === 'video' && template.category === 'presentation'
    ? (await import('../talk/scenes')).templateScenes(template, whole)
    : template

/**
 * The template's pages, size and kind replace the design's (an immer draft); its name
 * stays (docs/spec/shell.md, Names never come from a template). A video
 * without sound or captions of its own takes the template's (docs/spec/video.md, 1); its
 * library music is rendered after (`templateMusicFor`).
 */
export function takeTemplate(d: ArtboardDocument, template: Template) {
  d.width = template.width
  d.height = template.height
  d.pages = copyPages(template, undefined, sampleId)
  d.template = template.id
  // a deck's fly-through, its stops the slides (fly-through.md, 4.1), as docFromTemplate keys it
  if (template.flyThrough)
    d.flyThrough = rekeyFlyThrough(
      template.flyThrough,
      new Map(template.pages.map((p, i) => [p.id, d.pages[i]!.id])),
    )
  else delete d.flyThrough
  // the kind decides the editor the file opens in: a deck stays in Slides, a design
  // (or website, or app) in Design; a design and a video keep their kind
  // (docs/spec/video.md, 1)
  const kind = docKindFor(template.category)
  const was = resolveKind(d)
  if (!(kindFamily(was) === 'design' && kindFamily(kind) === 'design'))
    if ((was === 'deck') === (kind === 'deck')) d.kind = kind
  takeTemplateSound(d, template)
}

/**
 * One page's kept pages (`keepContent`) in its place; the page an earlier template made for
 * what had no room on it goes, its content is in them.
 */
export function putKept(d: ArtboardDocument, kept: Page[], at: number) {
  const [rest] = restOf(d.pages, at)
  if (rest) {
    remapPageLinks(d.pages, new Map([[rest.id, kept.at(-1)!.id]]))
    replacePage(d, at + 1, kept.slice(1))
  }
  replacePage(d, at, rest ? kept.slice(0, 1) : kept)
}

/**
 * Keeping content in a template on every page (an immer draft or a copy): the kept pages
 * replace the document's and the design is the template's, so design items chosen for
 * the old design go, with the deck theme they wrote (owner decision 2026-10-25,
 * docs/spec/template-semantics.md, The template's style). The one path for the Templates
 * panel, "Back to the template's design", the agent's apply_template and the CLI.
 */
export function keepInTemplate(d: ArtboardDocument, pages: Page[], templateId: string) {
  // page by page, so that sections and custom shows follow, also to pages with other ids
  let at = 0
  while (pages[at]) {
    const kept = [pages[at]!, ...restOf(pages, at)]
    if (d.pages[at]) putKept(d, kept, at)
    else d.pages.push(...kept)
    at += kept.length
  }
  while (d.pages[at]) replacePage(d, at, [])
  d.template = templateId
  if (!d.design) return
  delete d.design
  if (resolveKind(d) === 'deck') delete d.theme
}

/** the elements hold something of the user's: more than empty placeholders and master shapes */
export function holdsContent(els: CanvasElement[]): boolean {
  return els.some((e) => {
    if (e.master) return false
    if (e.type === 'text') return e.text.trim().length > 0
    if (e.type === 'image') return !!e.src
    return e.type !== 'group' || holdsContent(e.children)
  })
}

/** how a shell names the ways out of a refused restyle */
export interface RestyleWays {
  recolor: string
  write: string
  sample: string
}

/**
 * Why a whole template is not applied to this document, or null when it is: the agent's
 * apply_template, the CLI and MCP refuse a document that holds content (a video takes a
 * template whole). Keeping content left the old template's pictures over the new layout,
 * covering text, and squeezed its cards (Alpha trial, 2026-12-11; docs/spec/ai.md, Content
 * first and template tools). The Templates panel still keeps content, with the user watching.
 */
export function restyleRefusal(doc: ArtboardDocument, ways: RestyleWays): string | null {
  if (resolveKind(doc) === 'video' || !doc.pages.some((p) => holdsContent(p.elements))) return null
  return `the document already has content: applying a template does not restyle it. Change its colours and fonts with ${ways.recolor}, lay its content out on another template with ${ways.write}, or replace it with the template and its sample content with ${ways.sample}`
}

/**
 * Applying a template of this category keeps the document's content
 * (docs/spec/template-semantics.md, Keeping content): the document holds content and the
 * template is of its kind (a presentation on a deck, a website on a website, …). A video
 * never keeps it: it takes a template whole (owner decision, 2026-11-21; video.md, 1).
 */
export function keepsContent(doc: ArtboardDocument, category: string): boolean {
  const kind = resolveKind(doc)
  return (
    kind !== 'video' &&
    kindFamily(kind) === kindFamily(docKindFor(category)) &&
    doc.pages.some((p) => holdsContent(p.elements))
  )
}
