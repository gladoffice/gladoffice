// SPDX-License-Identifier: Apache-2.0
import type { TemplateCatalog } from '../components/config'
import { trackCategories } from '../i18n/template-names'
import { lexiconQueryShards } from '../search/lexicon-shards.mjs'
import {
  lazyTemplateSearch,
  type SearchResources,
  type TemplateSearch,
} from '../search/templateSearch'

/** Catalogue counts set display order; stable sorting keeps the previous order for ties. */
export function catalogCategories(
  library: Pick<TemplateCatalog, 'index' | 'categories'>,
): string[] {
  const counts = new Map<string, number>()
  for (const { category } of library.index) counts.set(category, (counts.get(category) ?? 0) + 1)
  const categories = library.categories ?? [...counts.keys()]
  return [...categories].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
}

/** Load only the requested scope; All is an explicit request for every category. */
export async function loadCatalog(
  library: TemplateCatalog,
  categories = catalogCategories(library),
) {
  const metas = (
    await Promise.all(categories.map((category) => library.loadCategory(category)))
  ).flat()
  trackCategories(library, categories)
  const byId = new Map(metas.map((meta) => [meta.id, meta]))
  return library.index.flatMap(({ id }) => (byId.has(id) ? [byId.get(id)!] : []))
}

const engines = new WeakMap<TemplateCatalog, Map<string, Promise<TemplateSearch>>>()

export function getCatalogSearch(
  library: TemplateCatalog,
  categories = catalogCategories(library),
): Promise<TemplateSearch> {
  let scopes = engines.get(library)
  if (!scopes) engines.set(library, (scopes = new Map()))
  const key = [...categories].sort().join(',')
  let engine = scopes.get(key)
  if (!engine) {
    engine = Promise.all([
      loadCatalog(library, categories),
      Promise.all(
        categories.map(
          (category) => library.loadSearchResources?.(category) ?? ({} as SearchResources),
        ),
      ),
    ]).then(([index, parts]) => {
      const resources: SearchResources = { extras: {}, lexicon: {}, categoryTerms: {} }
      // categories usually share one lexicon and one synonym table: copy each once
      const copied = new Set<object>()
      const merge = (into: object, from: object | undefined) => {
        if (from && !copied.has(from)) Object.assign(into, from)
        if (from) copied.add(from)
      }
      for (const part of parts) {
        Object.assign(resources.extras!, part.extras)
        merge(resources.lexicon!, part.lexicon)
        merge(resources.categoryTerms!, part.categoryTerms)
      }
      return lazyTemplateSearch(index, resources)
    })
    scopes.set(key, engine)
    void engine.catch(() => scopes!.delete(key))
  }
  return engine
}

// ── lexicon shards: the languages a query needs ────────────────────────────────
/** writing systems → the lexicon languages written in them */
const SCRIPT_LANGS: [RegExp, string[]][] = [
  [/[぀-ヿ㐀-鿿豈-﫿가-힯ᄀ-ᇿ]/, ['zh', 'zh-TW', 'ja', 'ko']],
  [/[Ѐ-ӿ]/, ['ru', 'uk']],
  [/[؀-ۿ]/, ['ar', 'fa']],
  [/[֐-׿]/, ['he']],
  [/[ऀ-ॿ]/, ['hi']],
  [/[ঀ-৿]/, ['bn']],
  [/[฀-๿]/, ['th']],
  [/[Ͱ-Ͽ]/, ['el']],
]
const LATIN_LANGS = ['cs', 'de', 'es', 'fr', 'id', 'it', 'ms', 'nl', 'pl', 'pt', 'sv', 'tr', 'vi']
const LATIN = /[a-zÀ-ɏ]/i

/** each engine's numbered lexicon buckets already added, by its pending build */
const extended = new WeakMap<Promise<TemplateSearch>, Set<string>>()

/** the shards are fetched while the engine's data loads and its index builds, not after */
async function addLexicons(
  library: TemplateCatalog,
  pending: Promise<TemplateSearch>,
  langs: string[],
  query: string,
) {
  let done = extended.get(pending)
  if (!done) extended.set(pending, (done = new Set()))
  const wanted = [...new Set(langs)].flatMap((lang) => {
    const count = library.lexiconShards?.[lang]
    return count
      ? lexiconQueryShards(query, count)
          .map((n) => ({ lang, n, key: `${lang}.${n}` }))
          .filter(({ key }) => !done.has(key))
      : []
  })
  const [engine, tables] = await Promise.all([
    pending,
    Promise.all(wanted.map(({ lang, n }) => library.loadLexicon!(lang, n))),
  ])
  wanted.forEach(({ key }, i) => {
    if (done.has(key)) return
    engine.extend(tables[i]!)
    done.add(key)
  })
  return engine
}

/**
 * Ranked ids for `query` in `categories`, with the lexicon shards it needs: the UI
 * language's, English's for a Latin query (style and look terms beyond their names),
 * those of the query's writing systems, and, when a Latin word matches nothing, every
 * Latin-script language (a word typed in another language than the UI's). Only buckets needed by the query are loaded. A library without a lexicon
 * loader searches its supplied resources as they are.
 */
export async function searchCatalog(
  library: TemplateCatalog,
  query: string,
  lang: string,
  categories = catalogCategories(library),
): Promise<string[]> {
  const pending = getCatalogSearch(library, categories)
  const indexed = pending.then((engine) => engine.prepare(query))
  if (!library.loadLexicon) {
    await indexed
    return (await pending).search(query)
  }
  const [engine] = await Promise.all([
    addLexicons(
      library,
      pending,
      [
        lang,
        // English style and look terms beyond their names (template-semantics.md)
        ...(LATIN.test(query) ? ['en'] : []),
        ...SCRIPT_LANGS.flatMap(([script, langs]) => (script.test(query) ? langs : [])),
      ],
      query,
    ),
    indexed,
  ])
  if (engine.unknownWords(query).some((word) => LATIN.test(word)))
    await addLexicons(library, pending, LATIN_LANGS, query)
  return engine.search(query)
}
