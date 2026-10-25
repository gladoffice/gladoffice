// SPDX-License-Identifier: Apache-2.0
// The template tools outside the app (docs/spec/ai.md, Content first and template tools):
// the catalogue search, applying a template and writing a document's content by role,
// with the artboard's own modules, and their decisions (Jev when configured, else the
// rules). Templates are in a repository checkout only.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  decidedRoles,
  parseContent,
  roleQuestions,
  slideRoles,
  UNPLACED_HINT,
  unplacedReport,
  writeContent,
} from '../../../artboard/src/agent/content'
import {
  CHOICE_HITS,
  hitOf,
  pickTemplate,
  ROLE_HITS,
  templateHits,
  templateQuestion,
  type TemplateHit,
  type TemplateQuery,
} from '../../../artboard/src/agent/templates'
import { keepContent, type KeepResult } from '../../../artboard/src/keep/apply'
import { estimateMeasurer } from '../../../artboard/src/keep/fit'
import { resolveKind } from '../../../artboard/src/export/html/kind'
import {
  getCatalogSearch,
  loadCatalog,
  catalogCategories,
} from '../../../artboard/src/gallery/catalogSearch'
import type { TemplateCatalog } from '../../../artboard/src/components/config'
import type { ArtboardDocument } from '../../../artboard/src/types'
import { docKindFor } from '../../../artboard/src/utils/pages'
import {
  adoptTemplateDesign,
  holdsContent,
  keepsContent,
  takeTemplate,
} from '../../../artboard/src/utils/take-template'
import { CATEGORY_SYNONYMS } from '../../../templates/src/category-synonyms'
import { decide } from '../decide'
import { templatesDir } from '../resources'
import { CliError, EXIT, type Warning } from '../result'
import { designFromTemplate, type LoadedTemplate } from './design'

function libraryDir(): string {
  const dir = templatesDir()
  if (!dir)
    throw new CliError(
      EXIT.file,
      'the template library is not part of the npm package',
      undefined,
      {
        reason: 'file_not_found',
        suggestion: 'run the CLI from a checkout of the GladOffice repository',
      },
    )
  return dir
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

/** concept → its words in every language, from the per-language shards */
function mergedLexicon(src: string): Record<string, string[]> {
  const merged: Record<string, string[]> = {}
  for (const lang of readJson<string[]>(join(src, 'lexicon-langs.json')))
    for (const [concept, terms] of Object.entries(
      readJson<Record<string, string[]>>(join(src, 'search', `lexicon.${lang}.json`)),
    ))
      merged[concept] = [...(merged[concept] ?? []), ...terms]
  return merged
}
let catalogue: TemplateCatalog | undefined

function library(): TemplateCatalog {
  if (!catalogue) {
    const src = join(libraryDir(), '..', 'src')
    let lexicon: Record<string, string[]> | undefined
    catalogue = {
      index: readJson(join(src, 'index.json')),
      loadCategory: async (category) => readJson(join(src, 'catalog', `${category}.json`)),
      loadSearchResources: async (category) => ({
        ...readJson<object>(join(src, 'search', `${category}.json`)),
        // every language's lexicon shard, merged once (docs/spec/architecture.md, Templates)
        lexicon: (lexicon ??= mergedLexicon(src)),
        categoryTerms: CATEGORY_SYNONYMS,
      }),
    }
  }
  return catalogue
}

/**
 * `design search`: the hits, the first with their page roles; with more than one of
 * the first hits to choose from, the decision (`decisions`) and, when Jev made it, the
 * `recommended` hit.
 */
export async function searchTemplates(
  q: TemplateQuery,
  load: (id: string) => LoadedTemplate,
  env: NodeJS.ProcessEnv,
): Promise<{
  hits: TemplateHit[]
  recommended?: string
  decisions?: 'jev' | 'rules'
  warning?: Warning
}> {
  const catalog = library()
  const scope = catalogCategories(catalog).filter(
    (c) => (!q.category || c === q.category) && (!q.kind || docKindFor(c) === q.kind),
  )
  const index = await loadCatalog(catalog, scope)
  const ranked = q.query ? (await getCatalogSearch(catalog, scope)).search(q.query) : null
  const metas = templateHits(index, ranked, q)
  const hits = metas.map((m, i) => (i < ROLE_HITS ? hitOf(m, load(m.id)) : hitOf(m)))
  const choices = metas.slice(0, CHOICE_HITS)
  if (choices.length < 2) return { hits }
  const request = q.query || q.category || ''
  const decided = await decide(env, { request }, { template: templateQuestion(request, choices) })
  return {
    hits,
    ...(decided.answers ? { recommended: pickTemplate(decided.answers, choices) } : {}),
    decisions: decided.decisions,
    ...(decided.warning ? { warning: decided.warning } : {}),
  }
}

/** a library template with its pictures inlined, as a template to lay pages out with */
function inlined(t: LoadedTemplate) {
  const { doc } = designFromTemplate(t)
  return { ...t, width: doc.width, height: doc.height, pages: doc.pages }
}

const hasContent = (doc: ArtboardDocument) => doc.pages.some((p) => holdsContent(p.elements))

/**
 * `design apply-template`: a document with content keeps it when the template is of its
 * kind; an empty design, or `sample`, takes the template whole.
 */
export function applyTemplateTo(
  doc: ArtboardDocument,
  template: LoadedTemplate,
  sample: boolean,
): { doc: ArtboardDocument; detail: Record<string, unknown> } {
  const t = inlined(template)
  if (sample || !hasContent(doc)) {
    const next = structuredClone(doc)
    takeTemplate(next, t)
    return { doc: next, detail: { keptContent: false, pages: next.pages.length } }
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
  const next = { ...doc, pages: result.pages }
  adoptTemplateDesign(next, template.id)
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
export async function writeContentTo(
  doc: ArtboardDocument,
  input: unknown,
  template: LoadedTemplate | undefined,
  env: NodeJS.ProcessEnv,
): Promise<{ doc: ArtboardDocument; detail: Record<string, unknown>; warning?: Warning }> {
  const kind = doc.kind ?? (template ? docKindFor(template.category) : resolveKind(doc))
  const parsed = parseContent(input, kind)
  if (!parsed.ok)
    throw new CliError(
      EXIT.usage,
      `the content is not pages: ${parsed.errors[0]}`,
      { errors: parsed.errors },
      { reason: 'invalid_argument', suggestion: 'run `gladoffice guide design` for the format' },
    )
  if (!template && !hasContent(doc))
    throw new CliError(
      EXIT.usage,
      'the file has no design to lay the content out with: give --template (design search finds one)',
      undefined,
      { reason: 'missing_argument' },
    )
  if (template && docKindFor(template.category) !== kind)
    throw new CliError(
      EXIT.usage,
      `"${template.id}" is not a template of the file's kind (${kind})`,
      undefined,
      { reason: 'invalid_argument' },
    )
  const slides = parsed.slides
  // the pages without a role, decided in one request; the rules for what is not decided
  const questions = roleQuestions(slides, kind)
  const asked = Object.keys(questions).length > 0
  const topic = (input as { topic?: unknown }).topic
  const request = (typeof topic === 'string' && topic.trim()) || slides[0]!.title || ''
  const decided = asked ? await decide(env, { request }, questions) : undefined
  const roles = slideRoles(slides, decidedRoles(decided?.answers), kind)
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
      roles,
      moved: result.moved,
      added: result.added,
      placed: result.placed,
      ...(result.split ? { split: result.split } : {}),
      ...(result.fonts.length ? { fonts: result.fonts } : {}),
      ...(result.unplaced.length ? { unplaced: unplacedReport(result), hint: UNPLACED_HINT } : {}),
      ...(decided ? { decisions: decided.decisions } : {}),
    },
    ...(decided?.warning ? { warning: decided.warning } : {}),
  }
}
