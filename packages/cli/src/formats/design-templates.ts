// SPDX-License-Identifier: Apache-2.0
// The template tools outside the app (docs/spec/ai.md, Content first and template tools):
// the catalogue search, applying a template and writing a document's content by role,
// with the artboard's own modules, and their decisions by the rules. Templates are in a
// repository checkout only.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  parseContent,
  slideRoles,
  UNPLACED_HINT,
  unplacedReport,
  writeContent,
} from '@gladoffice/artboard/agent/content'
import {
  hitOf,
  ONE_PAGE_HINT_CLI,
  onePageQuery,
  ROLE_HITS,
  templateHits,
  type TemplateHit,
  type TemplateQuery,
} from '@gladoffice/artboard/agent/templates'
import { keepContent, type KeepResult } from '@gladoffice/artboard/keep/apply'
import { estimateMeasurer } from '@gladoffice/artboard/keep/fit'
import { templatePageStep } from '@gladoffice/artboard/keep/template-page'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import { searchCatalog, loadCatalog, catalogCategories } from '@gladoffice/artboard/template-search'
import type { TemplateCatalog } from '@gladoffice/artboard/model'
import type { ArtboardDocument, AudioClip } from '@gladoffice/artboard/types'
import { templateMusicFor } from '@gladoffice/artboard/utils/template-sound'
import { categoryOfKind, docKindFor, kindFamily } from '@gladoffice/artboard/utils/pages'
import {
  holdsContent,
  keepInTemplate,
  keepsContent,
  takeTemplate,
} from '@gladoffice/artboard/utils/take-template'
import { CATEGORY_SYNONYMS } from '@gladoffice/templates/category-synonyms'
import { decodeSummary, type Columns } from '@gladoffice/templates/summary-core'
import { templatesDir } from '../resources'
import { CliError, EXIT, unavailable } from '../result'
import { designFromTemplate, type LoadedTemplate } from './design'

function libraryDir(): string {
  const dir = templatesDir()
  if (!dir)
    throw unavailable('this installation has no template library', 'library:templates', {
      suggestion: 'pass the path of a template .json file, or start from --blank WxH',
    })
  return dir
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

let catalogue: TemplateCatalog | undefined

function library(): TemplateCatalog {
  if (!catalogue) {
    const src = join(libraryDir(), '..', 'src')
    const lexicons = new Map<string, Record<string, string[]>>()
    catalogue = {
      // the summary is stored in columns (architecture.md, Templates › Summary format)
      index: decodeSummary(readJson<Columns>(join(src, 'index.json'))),
      loadCategory: async (category) => readJson(join(src, 'catalog', `${category}.json`)),
      loadSearchResources: async (category) => ({
        ...readJson<object>(join(src, 'search', `${category}.json`)),
        categoryTerms: CATEGORY_SYNONYMS,
      }),
      // the names files: a template's name in the query's language (design.md, Names first)
      loadNames: async (category, lang) => {
        const file = join(src, 'catalog', `${category}.${lang}.json`)
        return existsSync(file) ? readJson<Record<string, string>>(file) : {}
      },
      lexiconShards: readJson(join(src, 'lexicon-shards.json')),
      loadLexicon: async (lang, n) => {
        const key = `${lang}.${n}`
        let table = lexicons.get(key)
        if (!table) {
          table = readJson<Record<string, string[]>>(join(src, 'search', `lexicon.${key}.json`))
          lexicons.set(key, table)
        }
        return table
      },
    }
  }
  return catalogue
}

/** `design search`: the hits, the first with their page roles. */
export async function searchTemplates(
  q: TemplateQuery,
  load: (id: string) => LoadedTemplate,
): Promise<{ hits: TemplateHit[]; hint?: string }> {
  const catalog = library()
  const scope = catalogCategories(catalog).filter(
    (c) => (!q.category || c === q.category) && (!q.kind || categoryOfKind(c, q.kind)),
  )
  const index = await loadCatalog(catalog, scope)
  const ranked = q.query ? await searchCatalog(catalog, q.query, q.lang ?? 'en', scope) : null
  const metas = templateHits(index, ranked, q)
  const hits = metas.map((m, i) => (i < ROLE_HITS ? hitOf(m, load(m.id)) : hitOf(m)))
  // a landing page is one page: not a multi-page site template (showcase 06)
  const site = q.kind === 'site' || q.category === 'website'
  return { hits, ...(site && onePageQuery(q.query) ? { hint: ONE_PAGE_HINT_CLI } : {}) }
}

/** a library template with its pictures inlined, as a template to lay pages out with */
function inlined(t: LoadedTemplate) {
  const { doc } = designFromTemplate(t)
  return { ...t, width: doc.width, height: doc.height, pages: doc.pages }
}

const hasContent = (doc: ArtboardDocument) => doc.pages.some((p) => holdsContent(p.elements))

/**
 * `design apply-template`: a document with content keeps it when the template is of its
 * kind; an empty design, a video (docs/spec/video.md, 1), or `sample`, takes the template
 * whole.
 */
export function applyTemplateTo(
  doc: ArtboardDocument,
  template: LoadedTemplate,
  sample: boolean,
  onePage?: { templatePage: unknown; page?: unknown; layout?: unknown },
): { doc: ArtboardDocument; detail: Record<string, unknown>; music?: AudioClip[] } {
  const t = inlined(template)
  if (onePage) {
    // one page of it (docs/spec/agent-editors.md, One template page): added after the last
    // page unless --page names one; --layout names the page it lays out
    if (onePage.layout === true && onePage.page === undefined)
      throw new CliError(EXIT.usage, '--layout needs --page <n>', undefined, {
        reason: 'missing_argument',
      })
    const step = templatePageStep(doc, t, onePage, doc.pages.length - 1, estimateMeasurer)
    if ('error' in step)
      throw new CliError(EXIT.usage, step.error, undefined, { reason: 'invalid_argument' })
    const next = structuredClone(doc)
    step.apply(next)
    return { doc: next, detail: step.report }
  }
  if (sample || !hasContent(doc) || resolveKind(doc) === 'video') {
    const next = structuredClone(doc)
    // a video's library music from the template, still to be rendered (docs/spec/video.md, 1)
    const music = templateMusicFor(next, template)
    takeTemplate(next, t)
    return { doc: next, detail: { keptContent: false, pages: next.pages.length }, music }
  }
  if (!keepsContent(doc, template.category))
    throw new CliError(
      EXIT.usage,
      `keeping content needs a template of the document's kind (${resolveKind(doc)}); --sample-content replaces the design with the template and its sample content`,
      undefined,
      { reason: 'invalid_argument' },
    )
  const spill = resolveKind(doc) !== 'deck'
  const result = keepContent(doc, t, { measurer: estimateMeasurer, spill })
  const next = { ...doc }
  keepInTemplate(next, result.pages, template.id)
  return { doc: next, detail: keepReport(result) }
}

/** what keeping content did, with the text that found no slot (as `design write` reports it) */
export const keepReport = (result: KeepResult) => ({
  keptContent: true,
  chosen: result.chosen,
  moved: result.moved,
  added: result.added,
  placed: result.placed,
  ...(result.unplaced.length ? { unplaced: unplacedReport(result), hint: UNPLACED_HINT } : {}),
})

/**
 * `design write`: the pages laid out with the template, else with the file's own design
 * when it holds content. The kind is the file's, else the template's, else what the
 * file looks like.
 */
export function writeContentTo(
  doc: ArtboardDocument,
  input: unknown,
  template: LoadedTemplate | undefined,
): { doc: ArtboardDocument; detail: Record<string, unknown> } {
  const kind = doc.kind ?? (template ? docKindFor(template.category) : resolveKind(doc))
  const parsed = parseContent(input, kind)
  if (!parsed.ok)
    throw new CliError(
      EXIT.usage,
      `the content is not pages: ${parsed.errors[0]}`,
      { errors: parsed.errors },
      {
        reason: 'invalid_argument',
        suggestion: 'run `gladoffice guide design write-content` for the format',
      },
    )
  if (!template && !hasContent(doc))
    throw new CliError(
      EXIT.usage,
      'the file has no design to lay the content out with: give --template (design search finds one)',
      undefined,
      { reason: 'missing_argument' },
    )
  // a video takes a design's templates and a design a video's (docs/spec/video.md, 1)
  if (template && kindFamily(docKindFor(template.category)) !== kindFamily(kind))
    throw new CliError(
      EXIT.usage,
      `"${template.id}" is not a template of the file's kind (${kind})`,
      undefined,
      { reason: 'invalid_argument' },
    )
  const slides = parsed.slides
  // a page without a role gets the rules' role
  const roles = slideRoles(slides, {}, kind)
  const size = { width: doc.width, height: doc.height }
  const result = writeContent(
    slides,
    roles,
    size,
    template ? inlined(template) : doc,
    estimateMeasurer,
    kind,
  )
  return {
    doc: { ...doc, kind, pages: result.pages },
    detail: {
      template: template?.id ?? null,
      [kind === 'deck' ? 'slides' : 'pages']: result.pages.length,
      requested: slides.length,
      // pages beyond those given: entries split over more pages, text with no slot
      added: result.pages.length - slides.length,
      roles,
      moved: result.moved,
      ...(result.split ? { split: result.split } : {}),
      ...(result.emptySections.length ? { emptySections: result.emptySections } : {}),
      ...(parsed.ignored.length ? { ignored: parsed.ignored } : {}),
      ...(result.droppedLinks.length ? { droppedLinks: result.droppedLinks } : {}),
      ...(result.fonts.length ? { fonts: result.fonts } : {}),
      ...(result.unplaced.length ? { unplaced: unplacedReport(result), hint: UNPLACED_HINT } : {}),
    },
  }
}
