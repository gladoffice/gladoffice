// SPDX-License-Identifier: Apache-2.0
// The template tools outside the app (docs/spec/ai.md, Content first and template tools):
// the catalogue search, applying a template and writing a document's content by role,
// with the artboard's own modules, and their decisions by the rules. The templates are the
// checkout's, else our site's (library-site.ts).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import {
  parseContent,
  slideRoles,
  UNPLACED_HINT,
  unplacedReport,
  writeContent,
  type ContentSlide,
} from '@gladoffice/artboard/agent/content'
import { sampleTextOf, wordsOf } from '@gladoffice/artboard/agent/sample-text'
import {
  hitOf,
  ONE_PAGE_HINT_CLI,
  onePageQuery,
  ROLE_HITS,
  templateHits,
  type TemplateHit,
  type TemplateQuery,
} from '@gladoffice/artboard/agent/templates'
import { estimateMeasurer } from '@gladoffice/artboard/keep/fit'
import { templatePageStep } from '@gladoffice/artboard/keep/template-page'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import { searchCatalog, loadCatalog, catalogCategories } from '@gladoffice/artboard/template-search'
import type { TemplateCatalog, TemplateMeta } from '@gladoffice/artboard/model'
import type { ArtboardDocument, AudioClip, DocKind } from '@gladoffice/artboard/types'
import { templateMusicFor } from '@gladoffice/artboard/utils/template-sound'
import { categoryOfKind, docKindFor, kindFamily } from '@gladoffice/artboard/utils/pages'
import {
  holdsContent,
  restyleRefusal,
  takeTemplate,
} from '@gladoffice/artboard/utils/take-template'
import { templateScenes } from '@gladoffice/artboard/talk/scenes'
import { TEMPLATE_CATEGORIES } from '@gladoffice/templates/categories'
import { CATEGORY_SYNONYMS } from '@gladoffice/templates/category-synonyms'
import lexiconShards from '@gladoffice/templates/lexicon-shards.json'
import { decodeSummary, type Columns } from '@gladoffice/templates/summary-core'
import { CATALOGUE_NAME_LANGS } from '@gladoffice/templates/translations-core'
import { flagString, type ParsedArgs } from '../args'
import { assertAllowed, resolveInput } from '../fs'
import { siteFile, templatesAvailable } from '../library-site'
import type { CommandContext } from '../registry'
import { templatesDir } from '../resources'
import { CliError, EXIT, unavailable } from '../result'
import { designFromTemplate, loadTemplate, withPictures, type LoadedTemplate } from './design'

export const templateOf = (spec: string, ctx: CommandContext) =>
  loadTemplate(
    spec,
    ctx.env,
    (p) => resolveInput(p, ctx),
    (p) => assertAllowed(p, ctx.env, 'read'),
    ctx.warn,
  )

/** `--template <id|file.json>`, when given */
export async function templateFlag(args: ParsedArgs, ctx: CommandContext) {
  const spec = flagString(args, 'template')
  return spec === undefined ? undefined : withPictures(await templateOf(spec, ctx), ctx.env)
}

export function warnMissingImages(detail: Record<string, unknown>, ctx: CommandContext) {
  const missing = detail.missingAssets as string[] | undefined
  if (missing)
    ctx.warn({
      code: 'images_missing',
      message: `${missing.length} template image(s) were not found and became placeholders`,
      suggestion: 'set image sources with updateElement { "set": { "src": "data:…" } }',
    })
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T

let catalogue: TemplateCatalog | undefined

function checkoutLibrary(dir: string): TemplateCatalog {
  if (!catalogue) {
    const src = join(dir, '..', 'src')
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
      lexiconShards,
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

const siteCatalogues = new Map<string, Promise<TemplateCatalog>>()

/**
 * The catalogue of `categories` from our site. Its index is made of their files, which are
 * the site's of today: one carried in the package would miss every later template.
 */
function siteLibrary(categories: string[], env: NodeJS.ProcessEnv): Promise<TemplateCatalog> {
  const key = categories.join()
  let pending = siteCatalogues.get(key)
  if (!pending) {
    pending = readSiteLibrary(categories, env)
    pending.catch(() => siteCatalogues.delete(key))
    siteCatalogues.set(key, pending)
  }
  return pending
}

async function readSiteLibrary(
  categories: string[],
  env: NodeJS.ProcessEnv,
): Promise<TemplateCatalog> {
  const bytes = (path: string) => siteFile(env, 'templates', path)
  const json = async <T>(path: string, none: T): Promise<T> => {
    const file = await bytes(path)
    return file ? (JSON.parse(file.toString('utf8')) as T) : none
  }
  const metas = new Map(
    await Promise.all(
      categories.map(
        async (id) => [id, await json<TemplateMeta[]>(`catalog/${id}.json`, [])] as const,
      ),
    ),
  )
  return {
    index: [...metas.values()].flat(),
    loadCategory: async (category) => metas.get(category) ?? [],
    loadSearchResources: async (category) => ({
      ...(await json<object>(`search/${category}.json`, {})),
      categoryTerms: CATEGORY_SYNONYMS,
    }),
    // the prebuilt word index, a sixth of the search text's size
    loadSearchIndex: async (category) => {
      const index = await bytes(`search/${category}.idx`)
      if (!index) return undefined
      return {
        index: new Uint8Array(gunzipSync(index)),
        cjk: async () => new Uint8Array(gunzipSync((await bytes(`search/${category}.cjk`))!)),
        categoryTerms: CATEGORY_SYNONYMS,
        fileIds: metas.get(category)!.map((m) => m.id),
      }
    },
    // the other languages' names are in the catalogue itself
    loadNames: async (category, lang) =>
      CATALOGUE_NAME_LANGS.includes(lang) ? json(`catalog/${category}.${lang}.json`, {}) : {},
    lexiconShards,
    loadLexicon: (lang, n) => json(`search/lexicon.${lang}.${n}.json`, {}),
  }
}

/** `design search`: the hits, the first with their page roles. */
export async function searchTemplates(
  q: TemplateQuery,
  load: (id: string) => Promise<LoadedTemplate>,
  env: NodeJS.ProcessEnv,
): Promise<{ hits: TemplateHit[]; hint?: string }> {
  const wanted = (c: string) =>
    (!q.category || c === q.category) && (!q.kind || categoryOfKind(c, q.kind))
  const dir = templatesDir()
  if (!dir && !templatesAvailable(env))
    throw unavailable('this installation has no template library', 'library:templates', {
      suggestion: 'pass the path of a template .json file, or start from --blank WxH',
    })
  const catalog = dir
    ? checkoutLibrary(dir)
    : await siteLibrary(TEMPLATE_CATEGORIES.map((c) => c.id as string).filter(wanted), env)
  const scope = catalogCategories(catalog).filter(wanted)
  const index = await loadCatalog(catalog, scope)
  const ranked = q.query ? await searchCatalog(catalog, q.query, q.lang ?? 'en', scope) : null
  const metas = templateHits(index, ranked, q)
  const hits = await Promise.all(
    metas.map(async (m, i) => (i < ROLE_HITS ? hitOf(m, await load(m.id)) : hitOf(m))),
  )
  // a landing page is one page: not a multi-page site template (showcase 06)
  const site = q.kind === 'site' || q.category === 'website'
  return { hits, ...(site && onePageQuery(q.query) ? { hint: ONE_PAGE_HINT_CLI } : {}) }
}

/** the template (or one page of it) for a document of `kind`: a video takes each slide as a scene (video.md, 1) */
export const asScenes = (
  t: LoadedTemplate,
  kind: string | undefined,
  whole = true,
): LoadedTemplate =>
  kind === 'video' && t.category === 'presentation' ? { ...t, ...templateScenes(t, whole) } : t

/** a library template with its pictures inlined, as a template to lay pages out with */
function inlined(t: LoadedTemplate) {
  const { doc, missingAssets } = designFromTemplate(t)
  const { width, height, pages, flyThrough } = doc
  return {
    // the fly-through's stops are the new page ids
    t: { ...t, width, height, pages, ...(flyThrough ? { flyThrough } : {}) },
    missing: missingAssets.length ? { missingAssets } : {},
  }
}

const hasContent = (doc: ArtboardDocument) => doc.pages.some((p) => holdsContent(p.elements))

/**
 * `design apply-template`: an empty design, a video (docs/spec/video.md, 1), or `sample`,
 * takes the template whole; a document with content is refused (`restyleRefusal`).
 */
export function applyTemplateTo(
  doc: ArtboardDocument,
  template: LoadedTemplate,
  sample: boolean,
  onePage?: { templatePage: unknown; page?: unknown; layout?: unknown },
): { doc: ArtboardDocument; detail: Record<string, unknown>; music?: AudioClip[] } {
  const { t, missing } = inlined(asScenes(template, doc.kind, !onePage))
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
    return { doc: next, detail: { ...step.report, ...missing } }
  }
  const refused = !sample && restyleRefusal(doc, CLI_WAYS)
  if (refused) throw new CliError(EXIT.usage, refused, undefined, { reason: 'invalid_argument' })
  const next = structuredClone(doc)
  // a video's library music from the template, still to be rendered (docs/spec/video.md, 1)
  const music = templateMusicFor(next, template)
  takeTemplate(next, t)
  return { doc: next, detail: { keptContent: false, pages: next.pages.length, ...missing }, music }
}

const CLI_WAYS = {
  recolor: '`design apply` and recolorDesign',
  write: '`design write --template <id>`',
  sample: '--sample-content',
}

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
  const { doc: written, detail } = layContent(doc, parsed.slides, template, kind)
  return {
    doc: written,
    detail: { ...detail, ...(parsed.ignored.length ? { ignored: parsed.ignored } : {}) },
  }
}

/** The pages laid out with `template`, else with the file's own design. */
export function layContent(
  doc: ArtboardDocument,
  slides: ContentSlide[],
  template: LoadedTemplate | undefined,
  kind: DocKind,
): { doc: ArtboardDocument; detail: Record<string, unknown> } {
  // a video takes a design's templates and a design a video's (docs/spec/video.md, 1)
  if (template && kindFamily(docKindFor(template.category)) !== kindFamily(kind))
    throw new CliError(
      EXIT.usage,
      `"${template.id}" is not a template of the file's kind (${kind})`,
      undefined,
      { reason: 'invalid_argument' },
    )
  // a page without a role gets the rules' role
  const roles = slideRoles(slides, {}, kind)
  const size = { width: doc.width, height: doc.height }
  const from = template && inlined(template)
  const result = writeContent(slides, roles, size, from?.t ?? doc, estimateMeasurer, kind)
  return {
    doc: { ...doc, kind, pages: result.pages },
    detail: {
      template: template?.id ?? null,
      ...from?.missing,
      [kind === 'deck' ? 'slides' : 'pages']: result.pages.length,
      requested: slides.length,
      // pages beyond those given: entries split over more pages, text with no slot
      added: result.pages.length - slides.length,
      roles,
      ...sampleTextOf(result, from?.t ?? doc, wordsOf(slides)),
      moved: result.moved,
      ...(result.split ? { split: result.split } : {}),
      ...(result.emptySections.length ? { emptySections: result.emptySections } : {}),
      ...(result.droppedLinks.length ? { droppedLinks: result.droppedLinks } : {}),
      ...(result.fonts.length ? { fonts: result.fonts } : {}),
      ...(result.unplaced.length ? { unplaced: unplacedReport(result), hint: UNPLACED_HINT } : {}),
    },
  }
}
