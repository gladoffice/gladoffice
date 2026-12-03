// SPDX-License-Identifier: Apache-2.0
import type { CategoryEntry, TemplateCatalog, TemplateLibrary } from '../host/catalog-types'
import { languageSwitches, trackCategories } from '../i18n/template-names'
import { LATIN_LANGS, isLatin, lexiconBuckets, queryLangs, type Lexicon } from '../search/expand'
import { namesQuery } from '@gladoffice/i18n/search-rank'
import { templateNamesFirst, type TemplateNames } from '../search/names-first'
import { arrivingTemplateSearch, type TemplateSearch } from '../search/templateSearch'

/**
 * Catalogue counts set display order; stable sorting keeps the previous order for ties. A
 * category without templates is left out (it has no catalogue file to load).
 */
export function catalogCategories(
  library: Pick<TemplateCatalog, 'index' | 'categories'>,
): string[] {
  const counts = new Map<string, number>()
  for (const { category } of library.index) counts.set(category, (counts.get(category) ?? 0) + 1)
  // a category without templates has no catalogue file: it stays out until it has some
  const categories = (library.categories ?? [...counts.keys()]).filter((c) => counts.has(c))
  return categories.sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
}

type GroupedCatalog = Pick<TemplateLibrary, 'index' | 'categories' | 'categoryGroups'>

/**
 * The gallery's category list (docs/spec/shell.md, Category groups): the library's groups
 * first, each with its categories in the catalogue (one without any is left out; a group of
 * its own category is that category), then every category no group names, by count.
 */
export function categoryTree(library: GroupedCatalog): CategoryEntry[] {
  const present = catalogCategories(library)
  const grouped = new Set<string>()
  const entries: CategoryEntry[] = []
  for (const { id, name, icon, categories } of library.categoryGroups ?? []) {
    const children = categories.filter((category) => present.includes(category))
    for (const category of categories) grouped.add(category)
    if (!children.length) continue
    const single = categories.length === 1 && categories[0] === id
    entries.push({ id, name, icon, ...(single ? {} : { children }) })
  }
  for (const id of present) if (!grouped.has(id)) entries.push({ id })
  return entries
}

/** The categories an entry of the list keeps: a parent's in the catalogue, or the one */
export function categoryScope(library: GroupedCatalog, id: string): string[] {
  const group = categoryTree(library).find((entry) => entry.id === id && entry.children)
  return group?.children ?? [id]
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

type CatalogEngine = ReturnType<typeof arrivingTemplateSearch> & {
  /** the search's ids with the templates the query names first (its own names index) */
  namesFirst: ReturnType<typeof templateNamesFirst>
}
const engines = new WeakMap<TemplateCatalog, Map<string, Promise<CatalogEngine>>>()

/**
 * The scope's engine once its catalogue is in, its search data still loading, a category at
 * a time (`arrivingTemplateSearch`). Each source offers its index and a text fallback. An
 * engine whose catalogue or search data fails is dropped, and the next search loads it again.
 */
function catalogEngine(library: TemplateCatalog, categories: string[]): Promise<CatalogEngine> {
  let scopes = engines.get(library)
  if (!scopes) engines.set(library, (scopes = new Map()))
  const key = [...categories].sort().join(',')
  let engine = scopes.get(key)
  if (!engine) {
    // the search data loads beside the catalogue, not after it
    const sources = categories.map((category) => {
      const text = () => library.loadSearchResources?.(category) ?? Promise.resolve({})
      const resources = library.loadSearchIndex
        ? library
            .loadSearchIndex(category)
            .then(
              (staged) => (staged ? { staged, categoryTerms: staged.categoryTerms } : text()),
              text,
            )
        : text()
      void resources.catch(() => undefined)
      return { category, resources, text }
    })
    const drop = () => {
      if (scopes!.get(key) === engine) scopes!.delete(key)
    }
    engine = loadCatalog(library, categories).then((index) => {
      const search = Object.assign(arrivingTemplateSearch(index, sources), {
        namesFirst: templateNamesFirst(index),
      })
      void search.loaded.catch(drop)
      return search
    })
    void engine.catch(drop)
    scopes.set(key, engine)
  }
  return engine
}

/** The scope's engine once all its search data is in. */
export async function getCatalogSearch(
  library: TemplateCatalog,
  categories = catalogCategories(library),
): Promise<TemplateSearch> {
  const engine = await catalogEngine(library, categories)
  await engine.loaded
  return engine
}

/**
 * The numbered lexicon buckets of `langs` that `query` needs and `done` does not hold yet
 * (`<lang>.<n>`), loaded; each is added to `done` once loaded.
 */
async function lexiconTables(
  library: TemplateCatalog,
  langs: string[],
  query: string,
  done: Set<string>,
): Promise<Lexicon[]> {
  const wanted = lexiconBuckets(query, langs, library.lexiconShards ?? {}).filter(
    ({ key }) => !done.has(key),
  )
  const tables = await Promise.all(wanted.map(({ lang, n }) => library.loadLexicon!(lang, n)))
  return wanted.flatMap(({ key }, i) => {
    if (done.has(key)) return []
    done.add(key)
    return [tables[i]!]
  })
}

/**
 * The style picker's lexicon (editors.md, Style picker › Search): for each query, the
 * lexicon tables a template search of it loads (`queryLangs`) that it has not had yet.
 * Undefined for a library without a lexicon loader.
 */
export function lexiconLoader(
  library: TemplateCatalog,
  lang: () => string,
): ((query: string) => Promise<Lexicon[]>) | undefined {
  if (!library.loadLexicon) return undefined
  const done = new Set<string>()
  return (query) => lexiconTables(library, queryLangs(query, lang()), query, done)
}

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
  const [engine, tables] = await Promise.all([pending, lexiconTables(library, langs, query, done)])
  for (const table of tables) engine.extend(table)
  return engine
}

/**
 * The templates of `ids` a query names (docs/spec/shell.md, Home › Templates › Search by id):
 * its id, a template link's id, or its g-number (`g35211`, alone, among words or ending a
 * partial id), which ends the id after a hyphen.
 */
function idMatches(query: string, ids: string[]): string[] {
  const q = query.trim().toLowerCase()
  const link = /#\/templates\/([^?#\s]+)/.exec(q)?.[1]
  let id = q
  try {
    if (link) id = decodeURIComponent(link)
  } catch {}
  if (ids.includes(id)) return [id]
  const number = /(?:^|[\s/-])(g\d+)$/.exec(id)?.[1]
  return number ? ids.filter((each) => each.endsWith(`-${number}`)) : []
}

/**
 * Ranked ids for `query` in `categories`, with the lexicon shards it needs: the UI
 * language's, English's for a Latin query (style and look terms beyond their names),
 * those of the query's writing systems, and, when a Latin word matches nothing, every
 * Latin-script language (a word typed in another language than the UI's). Only buckets needed by the query are loaded. A library without a lexicon
 * loader searches its supplied resources as they are. The templates the query names by id
 * come first (`idMatches`); a query of one word that names some is answered from the index alone.
 * Then the templates whose name is the query, starts with it, or holds its words as whole words
 * (`templateNamesFirst`; docs/spec/editors/design.md, Templates › Names first), then the rest,
 * in the search's order. A template whose name in the interface language's names file the
 * query names is added in its tier when the search did not find it. Once `replaced` is aborted
 * (the query was typed over), the search reads no index and answers nothing: reading a common
 * word sorts its postings on the main thread.
 */
export async function searchCatalog(
  library: TemplateCatalog,
  query: string,
  lang: string,
  categories = catalogCategories(library),
  replaced?: AbortSignal,
): Promise<string[]> {
  const scope = new Set(categories)
  const named = idMatches(
    query,
    library.index.flatMap(({ id, category }) => (scope.has(category) ? [id] : [])),
  )
  if (named.length && !/\s/.test(query.trim())) return named
  const pending = catalogEngine(library, categories)
  const withNamed = (ids: string[]) => (named.length ? [...new Set([...named, ...ids])] : ids)
  const expanded = library.loadLexicon
    ? addLexicons(library, pending, queryLangs(query, lang), query)
    : pending
  // the names files load beside the search data, and the names index is built in slices once
  // they and the catalogue are in; a query of one character or of stop words alone keeps the
  // search's order and needs neither
  const files: { in: boolean; names?: TemplateNames } = { in: false }
  const prepared = namesQuery(query, lang)
    ? Promise.all([pending, scopeNames(library, categories, lang)]).then(([engine, names]) => {
        // a replaced search never starts (and so never replaces) the shared names index
        if (replaced?.aborted) return
        Object.assign(files, { in: true, names })
        return engine.namesFirst.prepare(lang, names)
      })
    : undefined
  void prepared?.catch(() => undefined)
  const [engine] = await Promise.all([expanded, pending.then((engine) => engine.prepare(query))])
  if (replaced?.aborted) return []
  if (library.loadLexicon && engine.unknownWords(query).some(isLatin))
    await addLexicons(library, pending, LATIN_LANGS, query)
  if (replaced?.aborted) return []
  const ranked = engine.search(query)
  // names files still on their way never hold the results back: the search's order
  if (!prepared || !files.in) return replaced?.aborted ? [] : withNamed(ranked)
  await prepared
  // a query typed over while its names index built ranks no names
  if (replaced?.aborted) return []
  return withNamed((await pending).namesFirst(ranked, query, lang, files.names))
}

/**
 * each library's names files by language and category, the files that failed in the interface
 * language last asked for, and each scope's merged names (the names index keys on that object)
 */
const scopeNamesCache = new WeakMap<
  TemplateCatalog,
  {
    lang: string
    /** `languageSwitches.count` when the failures were last forgotten */
    switches: number
    files: Map<string, Promise<TemplateNames>>
    failed: Set<string>
    merged: Map<string, Promise<TemplateNames>>
  }
>()

/**
 * The names in `lang` of the templates in `categories` from the catalogue's names files
 * (`loadNames`: the languages whose names are not in the metadata), loaded beside the search;
 * undefined without a loader. A file that fails leaves its names out until the interface
 * language changes (English included) or the page reloads: every keystroke, or another
 * scope, would ask for it again otherwise. One merged object per scope while its files last.
 */
async function scopeNames(
  library: TemplateCatalog,
  categories: string[],
  lang: string,
): Promise<TemplateNames | undefined> {
  if (!library.loadNames) return undefined
  let cache = scopeNamesCache.get(library)
  if (!cache)
    scopeNamesCache.set(
      library,
      (cache = {
        lang,
        switches: languageSwitches.count,
        files: new Map(),
        failed: new Set(),
        merged: new Map(),
      }),
    )
  // a switch of the UI language, seen by a search or not, forgets the failed files
  if (cache.lang !== lang || cache.switches !== languageSwitches.count) {
    for (const key of cache.failed) cache.files.delete(key)
    cache.failed.clear()
    cache.merged.clear()
    cache.lang = lang
    cache.switches = languageSwitches.count
  }
  if (lang === 'en') return undefined
  const { files, failed, merged } = cache
  const scope = `${lang}:${[...categories].sort().join(',')}`
  const known = merged.get(scope)
  if (known) return known
  const names = Promise.all(
    categories.map((category) => {
      const key = `${lang}:${category}`
      let file = files.get(key)
      if (!file) {
        file = library.loadNames!(category, lang).catch(() => {
          failed.add(key)
          return {}
        })
        files.set(key, file)
      }
      return file
    }),
  ).then((all) => Object.assign({}, ...all) as TemplateNames)
  merged.set(scope, names)
  return names
}
