// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import MiniSearch from 'minisearch'
import type { TemplateMeta } from '../types'
import { CJK_RE, foldDiacritics } from './lexicon-shards.mjs'
import { QUERY_STOPWORDS, queryExpansion, type Lexicon, type Slot } from './expand'
import {
  CJK_CODE_LENGTH,
  CJK_CODED_RE,
  FIELDS,
  Stager,
  codeCjk,
  indexTokens,
  toIndexed,
  tokenize,
  wordLength,
  type IndexedTemplate,
  type SearchResources,
  type StagedCjk,
  type StagedWords,
} from './stage'
import { Joined, type Occurrences, type TermData } from './joined'
import {
  REQUEST_TEMPLATES,
  settle,
  stageInWorkers,
  type StageOffThread,
  type StagePool,
} from './stage-pool'
export { foldDiacritics } from './lexicon-shards.mjs'
export { indexTokens, isCodedCjk, tokenize, wordLength } from './stage'
export type { SearchResources } from './stage'
export type { StageOffThread } from './stage-pool'

/**
 * One search engine for everywhere templates are searched (web gallery and the
 * editor's Templates panel).
 *
 * - Indexes name + tags + category + description across EVERY locale at once,
 *   so a French user typing "anniversaire", a Chinese user typing "poster" in Chinese and an
 *   English user typing "poster" all hit the same template.
 * - Deterministic, fully client-side, no AI: prefix + fuzzy term matching with
 *   field boosts.
 * - CJK-aware tokenization: Chinese/Japanese/Korean text carries no spaces, so
 *   we index unigrams + bigrams for CJK runs (a four-character run ABCD gives A B C D
 *   AB BC CD) and plain words for everything else. Queries tokenize the same
 *   way, which makes substring-style CJK search behave naturally.
 */

// ── multilingual query expansion (expand.ts) ────────────────────────────────
type Query = string | { combineWith: 'AND' | 'OR'; queries: Query[]; fuzzy?: false }

/**
 * A query position as MiniSearch runs it: each alternative is its own AND node, since a
 * string's terms are combined with the enclosing operator, and CJK text tokenizes into
 * many unigrams/bigrams. Typo tolerance is for what the user typed: the words of the
 * concepts it stands for match as written ("mature" for "adult" would otherwise reach
 * "nature", one edit away)
 */
const slotQuery = (part: Slot, fields?: string[]): Query => ({
  combineWith: 'OR',
  queries: part.alts.map((alt) => ({
    combineWith: 'AND',
    queries: [alt],
    ...(alt === part.text ? {} : { fuzzy: false as const }),
  })),
  ...(fields ? { fields } : {}),
})

/**
 * What a query word naming a style searches: everything but the other styles' words, where a
 * botanical style's "botanical watercolor" would pass for the watercolor style
 */
const STYLE_FIELDS = FIELDS.filter((field) => field !== 'styleWords')

export interface TemplateSearch {
  /** ranked ids for a free-text query (all locales, fuzzy, prefix, CJK-aware) */
  search: (query: string) => string[]
  /** add a language's lexicon (concept → terms) to the query expansion */
  extend: (lexicon: Lexicon) => void
  /** the query's words that match no template and no lexicon term */
  unknownWords: (query: string) => string[]
  /**
   * Index what `query` needs, in chunks that yield to the event loop, so `search` and
   * `unknownWords` answer it without indexing synchronously (`lazyTemplateSearch`)
   */
  prepare: (query: string) => Promise<void>
}

const lowerCase = (term: string) => term.toLowerCase()

/**
 * Without `cjk`, CJK words are left out of the index but still count in its field
 * lengths (MiniSearch counts the tokens before `processTerm`, and a CJK word and its
 * code are one to one): every other word scores as in the full index, and a word
 * without CJK can never match a coded CJK one. `quickIndex` adds them later.
 */
function createIndex(resources?: SearchResources, cjk = true) {
  return new MiniSearch<IndexedTemplate>({
    fields: [...FIELDS],
    storeFields: ['id'],
    // left out, CJK words need no code
    tokenize: cjk ? indexTokens : tokenize,
    processTerm: cjk ? lowerCase : (term) => (CJK_RE.test(term[0]!) ? null : lowerCase(term)),
    searchOptions: {
      tokenize: indexTokens,
      processTerm: lowerCase,
      boost: {
        names: 3,
        tagsText: 2.2,
        styles: 2.2,
        uses: 2.2,
        category: 2,
        facets: 1.2,
        descriptions: 1,
        text: 0.6,
        styleWords: 0.5,
      },
      // with the multilingual data loaded, 1–2 letter words must match whole words:
      // as prefixes "a" or "d" match nearly every template
      prefix: resources ? (term: string) => wordLength(term) > 2 : true,
      // fuzzy typo-tolerance only helps alphabetic terms; single CJK chars
      // must match exactly or everything matches everything.
      // With the multilingual data loaded, short words are names ("ppt", "cv", "ui"): one
      // typo would turn "ppt" into "app", so they match exactly or as a prefix only
      fuzzy: (term) => (CJK_CODED_RE.test(term) || (resources && term.length < 4) ? false : 0.2),
      combineWith: 'AND',
    },
  })
}

/** one query word as MiniSearch runs it (internal): its matches and their scores by document */
interface TermQuery {
  term: string
  fuzzy: number | boolean
  prefix: boolean
  termBoost: number
}
type TermHits = Map<number, { score: number; terms: string[]; match: Record<string, string[]> }>
interface MiniSearchInternals {
  _index: TermTree
  /** field name → its number */
  _fieldIds: Record<string, number>
  executeQuerySpec: (query: TermQuery, options: Record<string, unknown>) => TermHits
  /** counts one occurrence of `term` in a field of a document (by their numbers) */
  addTerm: (fieldId: number, documentId: number, term: string) => void
  _options: { searchOptions: Record<string, unknown> }
  _documentCount: number
  addDocumentId: (id: string) => number
  saveStoredFields: (documentId: number, doc: IndexedTemplate) => void
  addFieldLength: (documentId: number, fieldId: number, count: number, length: number) => void
}
/** MiniSearch's radix tree of the indexed words (internal) */
interface TermTree {
  /** the root node: edge → child node */
  _tree: Map<string, unknown>
  /** the words within `maxDistance` edits of `term` */
  fuzzyGet: (term: string, maxDistance: number) => Map<string, unknown>
  /** the data of `term`, created by `initial` when it has none */
  fetch: (term: string, initial: () => TermData) => TermData
  /** the data of `term` */
  get: (term: string) => TermData | undefined
  /** the words that start with `prefix` (itself included) and their data */
  atPrefix: (prefix: string) => Iterable<[string, TermData]>
  /** stores `data` as the data of `term` */
  set: (term: string, data: TermData | Occurrences) => void
}

/** documents kept over all the remembered words of an index: 12 bytes each */
const TERM_MEMO_DOCS = 200_000
/** the search options that change a word's scores, always the index's own in this module (its fields are in the key) */
const SCORING_OPTIONS = ['boost', 'weights', 'maxFuzzy', 'bm25', 'boostDocument']

/**
 * A word without CJK looks for its typos among the words without CJK only: a coded CJK
 * word shares no character with it, so it is at least the word's length away, more than
 * the edits a typo may make. The coded CJK words, more than half of the full index's
 * tree, were half the time of each typo search.
 */
function typosWithoutCjk(tree: TermTree) {
  const fuzzyGet = tree.fuzzyGet.bind(tree)
  // the same tree less the root's edges into coded CJK words (no edge leads to both)
  const withoutCjk = new (tree.constructor as new (root: Map<string, unknown>) => TermTree)(
    new Map([...tree._tree].filter(([edge]) => !CJK_CODED_RE.test(edge))),
  )
  const typos = withoutCjk.fuzzyGet.bind(withoutCjk)
  tree.fuzzyGet = (term, maxDistance) =>
    (CJK_CODED_RE.test(term) ? fuzzyGet : typos)(term, maxDistance)
}

/**
 * Looks each query word up once in a finished index (no document is added after it) and
 * remembers its documents and scores, the most recently used first. Finding a word's
 * typos walks the radix tree of every word in every language, and scoring a common word
 * ("day", "de") reads thousands of documents; together they were nearly all of a
 * search's time, and the same words come back: from each key typed, from the
 * all-but-one-word retries, and from the lexicon's concepts (every language's name for
 * an occasion stands for the same English words). The results are the same, in the same
 * order: MiniSearch combines the remembered scores as it would the computed ones. Only
 * the documents and scores are kept, which is all `search` reads (a match's `terms` and
 * `match` stay empty).
 */
function memoizeTerms(mini: MiniSearch<IndexedTemplate>): () => void {
  const inner = mini as unknown as MiniSearchInternals
  typosWithoutCjk(inner._index)
  const run = inner.executeQuerySpec.bind(inner)
  const own = inner._options.searchOptions
  const memo = new Map<string, { ids: Int32Array; scores: Float64Array }>()
  let kept = 0
  inner.executeQuerySpec = (query, options) => {
    if (SCORING_OPTIONS.some((name) => name in options && options[name] !== own[name]))
      return run(query, options)
    // a style word searches fewer fields (STYLE_FIELDS): its own entry
    const fields = options.fields as string[] | undefined
    const key = `${fields && fields !== own.fields ? fields.join(',') : ''} ${query.fuzzy} ${query.prefix} ${query.termBoost} ${query.term}`
    let hit = memo.get(key)
    if (hit) memo.delete(key)
    else {
      const hits = run(query, options)
      if (hits.size > TERM_MEMO_DOCS) return hits
      hit = { ids: new Int32Array(hits.size), scores: new Float64Array(hits.size) }
      let i = 0
      for (const [id, { score }] of hits) {
        hit.ids[i] = id
        hit.scores[i++] = score
      }
      kept += hits.size
    }
    memo.set(key, hit)
    for (const [oldest, { ids }] of memo) {
      if (kept <= TERM_MEMO_DOCS) break
      memo.delete(oldest)
      kept -= ids.length
    }
    // fresh entries, in the computed order: MiniSearch adds the other words' scores into them
    const out: TermHits = new Map()
    for (let i = 0; i < hit.ids.length; i++)
      out.set(hit.ids[i]!, { score: hit.scores[i]!, terms: [query.term], match: {} })
    return out
  }
  // for words added later (`quickIndex`)
  return () => {
    memo.clear()
    kept = 0
  }
}

/**
 * Indexes like `MiniSearch.add`, into the same index, at a fraction of the cost
 * (`arriving`). MiniSearch adds each occurrence of a word on its own: a walk down the
 * radix tree and three map updates, 3.2 million times for the catalogue, with a set of
 * each field's words to count them. Here the documents' words are staged (`Stager`,
 * stage.ts: each word's occurrences in a plain list), on the main thread or in Web
 * Workers, a part of the scope each, and joined as the parts come (`Joined`, joined.ts);
 * the words go into the tree only once all documents are in (`fill`), in the order they
 * first occur in the scope, which gives the tree the same shape. A word's data is built from
 * its parts' lists when a search first looks it up, with its fields and documents in
 * MiniSearch's order: a search reads a handful of words, never most of the 2.9 million
 * (word, field, document) entries.
 *
 * With the multilingual data loaded (`cjkBeside`), the coded CJK words are kept in a hash
 * map beside the tree and only ever looked up whole: they are one or two characters,
 * which never match as a prefix or with a typo (`createIndex`). A prefix (`unknownWords`
 * asks whether a word has any match) finds the word and the bigrams it starts. Without
 * that data a CJK word is a prefix whose matches score in the tree's order: the words go
 * into the tree (`addCjkTerms`).
 */
function quickIndex(mini: MiniSearch<IndexedTemplate>, joined: Joined, cjkBeside: boolean) {
  const inner = mini as unknown as MiniSearchInternals
  const tree = inner._index
  /** a coded CJK word's number, if it has one or two characters */
  const cjkKey = (term: string) => {
    if (term.length !== CJK_CODE_LENGTH && term.length !== 2 * CJK_CODE_LENGTH) return -1
    const codes = []
    for (let i = 0; i < term.length; i += CJK_CODE_LENGTH) {
      let offset = 0
      for (let k = 0; k < CJK_CODE_LENGTH; k++) offset = offset * 32 + term.charCodeAt(i + k) - 0x80
      codes.push(0x3040 + offset)
    }
    return codes.length === 1 ? codes[0]! : 0x10000 * (codes[0]! + 1) + codes[1]!
  }
  const cjkWord = (key: number) =>
    codeCjk(
      key < 0x10000
        ? String.fromCharCode(key)
        : String.fromCharCode(Math.floor(key / 0x10000) - 1, key % 0x10000),
    )
  const built = new WeakMap<Occurrences, TermData>()
  const data = (value: TermData | Occurrences | undefined) => {
    if (!value || value instanceof Map) return value
    let out = built.get(value)
    if (!out) built.set(value, (out = joined.data(value)))
    return out
  }
  return {
    /**
     * Adds the scope's documents (`ids`, numbered from 0) with their field lengths, then
     * the words joined so far in the order they first occur; a step between yields (`inSlices`).
     */
    *fill(ids: string[]): Generator<void, void> {
      const lengths = joined.lengths.slice()
      const words = joined.ordered()
      for (let doc = 0; doc < ids.length; doc++) {
        const id = inner.addDocumentId(ids[doc]!)
        inner.saveStoredFields(id, { id: ids[doc]! } as IndexedTemplate)
        for (let field = 0; field < FIELDS.length; field++)
          inner.addFieldLength(
            id,
            field,
            inner._documentCount - 1,
            lengths[doc * FIELDS.length + field]!,
          )
        if (doc % 256 === 255) yield
      }
      for (let i = 0; i < words.length; i++) {
        tree.set(words[i]![0], words[i]![1])
        if (i % 256 === 255) yield
      }
    },
    /**
     * Without the multilingual data: a part's CJK words into the tree, as MiniSearch adds
     * them (only ever one part, the whole scope, in document order).
     */
    addCjkTerms({ keys, postings, offsets }: StagedCjk) {
      for (let k = 0; k < keys.length; k++) {
        const term = cjkWord(keys[k]!)
        for (let i = offsets[k]!; i < offsets[k + 1]!; i += 3)
          for (let n = 0; n < postings[i + 2]!; n++)
            inner.addTerm(postings[i + 1]!, postings[i]!, term)
      }
    },
    /** builds a word's data when a search looks it up; after `memoizeTerms` */
    lookUp() {
      const { get, atPrefix, fuzzyGet } = tree
      const { cjk, bigrams } = joined
      const beside = (term: string) => cjkBeside && CJK_CODED_RE.test(term)
      tree.get = (term) => data(beside(term) ? cjk.get(cjkKey(term)) : get.call(tree, term))
      tree.atPrefix = (prefix) => {
        if (!beside(prefix))
          return [...atPrefix.call(tree, prefix)].map(([term, value]) => [term, data(value)!])
        const key = cjkKey(prefix)
        const longer = prefix.length === CJK_CODE_LENGTH ? (bigrams.get(key) ?? []) : []
        return [key, ...longer].flatMap((word) => {
          const list = cjk.get(word)
          return list
            ? [[word === key ? prefix : cjkWord(word), data(list)!] as [string, TermData]]
            : []
        })
      }
      tree.fuzzyGet = (term, maxDistance) =>
        new Map(
          [...(fuzzyGet.call(tree, term, maxDistance) as Map<string, [Occurrences, number]>)].map(
            ([word, [value, distance]]) => [word, [data(value), distance]],
          ),
        )
    },
  }
}

/** the index for a query: with the CJK words when the query has CJK */
type Indexes = (cjk: boolean) => MiniSearch<IndexedTemplate>

/** profession and literary styles name a subject ("Bakery", "Haiku"), never a condition */
const SUBJECT_STYLE = /^(prof|lit)-/

/**
 * The lowercased English names of the styles and looks the templates have (their `s`,
 * named in the order of their `styles` then `looks`), less the subject styles.
 */
function styleWords(metas: TemplateMeta[], resources?: SearchResources): Set<string> {
  const out = new Set<string>()
  for (const m of metas) {
    const ids = [...(m.styles ?? []), ...(m.looks ?? [])]
    for (const [i, name] of (resources?.extras?.[m.id]?.s ?? []).entries())
      if (!SUBJECT_STYLE.test(ids[i] ?? '')) out.add(name.toLowerCase())
  }
  return out
}

function searcher(
  index: Indexes,
  resources: SearchResources | undefined,
  prepare: TemplateSearch['prepare'],
  styles: Set<string>,
): TemplateSearch {
  // category synonyms expand at query time ("diapositivas" → "presentation"); copying ~70
  // terms into every document would multiply the index build time
  const expansions: Record<string, string[]> = { ...resources?.lexicon }
  for (const [id, terms] of Object.entries(resources?.categoryTerms ?? {})) {
    const name = id.replace(/-/g, ' ')
    expansions[name] = [...(expansions[name] ?? []), ...terms]
  }
  const expansion = queryExpansion(expansions)
  const categories = new Set(
    Object.keys(resources?.categoryTerms ?? {}).map((id) => id.replace(/-/g, ' ')),
  )
  // `styles`: the styles and looks the indexed templates have, by their English names: the
  // lexicon's concepts for them (a look's words are kept like a style's). A style no template
  // has, and a profession or literary style ("Weddings", "Cafe", "Bakery"), is no condition:
  // its words stay subject words
  const namesStyle = (part: Slot) => part.concepts.some((c) => styles.has(c))
  const namesCategory = (part: Slot) => part.concepts.some((c) => categories.has(c))
  const idsIn = (mini: MiniSearch<IndexedTemplate>, parts: Slot[]) =>
    mini
      .search({
        combineWith: 'AND',
        queries: parts.map((part) => slotQuery(part, namesStyle(part) ? STYLE_FIELDS : undefined)),
      } as never)
      .map((r) => r.id as string)

  return {
    extend: expansion.extend,
    prepare,
    unknownWords: (query) =>
      foldDiacritics(query.toLowerCase())
        .split(/\s+/)
        .filter(
          (word) =>
            word &&
            !QUERY_STOPWORDS.has(word) &&
            !expansion.has(word) &&
            index(CJK_RE.test(word)).search(word, { fuzzy: false, prefix: word.length > 2 })
              .length === 0,
        ),
    search: (query: string) => {
      const q = query.trim()
      if (!q) return []
      if (expansion.empty)
        return index(CJK_RE.test(q))
          .search(q)
          .map((r) => r.id as string)
      const slots = expansion.slots(q)
      // the concepts are English, but a lexicon could still name one in CJK
      const mini = index(
        CJK_RE.test(q) || slots.some((p) => p.concepts.some((c) => CJK_RE.test(c))),
      )
      const ids = (parts: Slot[]) => idsIn(mini, parts)
      // every part must match; if that leaves nothing, accept results missing any one part
      // (one typo or unknown word) — never results matching just one word of a long query,
      // unless that word is the query's style
      const hits = ids(slots)
      if (hits.length || slots.length < 2) return hits
      // the results missing each word take turns, those keeping a named category first,
      // so neither the category nor the subject disappears from the top of the list. A
      // style word is never the one missing: results in another style would look like matches
      const isStyle = slots.map(namesStyle)
      const groups = slots
        .flatMap((part, skip) =>
          isStyle[skip]
            ? []
            : [{ kept: namesCategory(part) ? 0 : 1, ids: ids(slots.filter((_, k) => k !== skip)) }],
        )
        .filter((g) => g.ids.length)
        .sort((a, b) => b.kept - a.kept)
      const out = new Set<string>()
      for (let i = 0; groups.some((g) => i < g.ids.length); i++)
        for (const g of groups) if (i < g.ids.length) out.add(g.ids[i]!)
      if (out.size) return [...out]
      // nothing keeps the style words and all but one other word: the style words alone
      const style = slots.filter((_, k) => isStyle[k])
      return style.length && style.length < slots.length ? ids(style) : []
    },
  }
}

export function buildTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
): TemplateSearch {
  const mini = createIndex(resources)
  mini.addAll(metas.map((m) => toIndexed(m, resources?.extras?.[m.id], resources?.styleWords)))
  memoizeTerms(mini)
  return searcher(
    () => mini,
    resources,
    async () => {},
    styleWords(metas, resources),
  )
}

/** milliseconds of indexing between two yields to the event loop: below a frame */
const SLICE_MS = 12

/**
 * Resolves in a new task. A timer would do, but browsers hold nested timers back 4 ms
 * each, and a first search's index yields about a hundred times.
 */
const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

/** runs `steps` to the end in slices of `SLICE_MS`, each in a new task */
async function inSlices<T>(steps: Generator<void, T>): Promise<T> {
  for (;;) {
    await nextTask()
    const end = performance.now() + SLICE_MS
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return step.value
      if (performance.now() >= end) break
    }
  }
}

/** runs `steps` to the end at once */
function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/** A part of a scope's search data, in or still loading: a category's (`getCatalogSearch`). */
export interface SearchSource {
  /** the category whose templates it covers; every template when left out */
  category?: string
  resources: SearchResources | Promise<SearchResources>
}

/**
 * Same engine, indexed when a query needs it, from search data that may still be loading,
 * a source (category) at a time. As a source comes in, its templates are staged, in Web
 * Workers (`stageInWorkers`, at most `REQUEST_TEMPLATES` a request) or on the main thread
 * in slices of time that yield to the event loop, since indexing the multilingual
 * catalogue takes a second or more, which would freeze typing; the parts are joined as
 * they come (`Joined`), and once every part is in, the index is filled in slices
 * (`quickIndex`). The index starts without the CJK words (half of the catalogue's): the
 * workers stage them for the first query with CJK or once the full index is in, the main
 * thread only for a query with CJK; they are joined for the first query with CJK, and the
 * index then answers every query. `prepare` resolves once the index answers its query; `search`
 * without `prepare` indexes synchronously, which needs every source in. `loaded` settles
 * once every source is in, or one failed.
 */
function arriving(
  metas: TemplateMeta[],
  given: SearchSource[],
  multilingual: boolean,
  offThread: StageOffThread,
): TemplateSearch & { loaded: Promise<void> } {
  const ids = metas.map((meta) => meta.id)
  const of = (category?: string) =>
    metas.flatMap((meta, i) => (category === undefined || meta.category === category ? [i] : []))
  const sources = given.map(({ category, resources }) => ({ numbers: of(category), resources }))
  // the templates of a category no source names have no search data
  const named = new Set(given.map(({ category }) => category))
  if (!named.has(undefined)) {
    const rest = metas.flatMap((meta, i) => (named.has(meta.category) ? [] : [i]))
    if (rest.length || !sources.length) sources.push({ numbers: rest, resources: {} })
  }
  /** each source's search data, once it is in */
  const came = sources.map(({ resources }) =>
    resources instanceof Promise ? undefined : resources,
  )
  sources.forEach(({ resources }, s) => {
    if (resources instanceof Promise)
      void resources.then(
        (value) => (came[s] = value),
        () => undefined,
      )
  })
  /** whether a source's templates have gone to be staged */
  const queued = sources.map(() => false)
  interface Part {
    numbers: number[]
    resources: SearchResources
    docs: IndexedTemplate[]
    words?: boolean
    cjk?: boolean
    /** asks its worker for its CJK words */
    askCjk?: () => void
  }
  const parts: Part[] = []
  const text = (part: Part, i: number) => {
    const meta = metas[part.numbers[i]!]!
    return (part.docs[i] ??= toIndexed(
      meta,
      part.resources.extras?.[meta.id],
      part.resources.styleWords,
    ))
  }
  const joined = new Joined(metas.length)
  /** the CJK words staged without the multilingual data, for `addCjkTerms` */
  const cjkTerms: StagedCjk[] = []
  const styles = new Set<string>()
  const words = settle<void>()
  const cjkWords = settle<void>()
  const loaded = Promise.all(sources.map(({ resources }) => resources)).then(() => undefined)
  void loaded.catch(() => undefined)
  let pool: StagePool | null = null
  let started = false
  let final:
    | {
        mini: MiniSearch<IndexedTemplate>
        quick: ReturnType<typeof quickIndex>
        forget: () => void
      }
    | undefined
  let filling: { steps: Generator<void, void>; done: () => void } | undefined
  let cjkWanted = false
  let cjkJoining = false
  let cjkIn = false
  /** the parts the main thread stages */
  const onMain: Part[] = []

  const newIndex = () => {
    const mini = createIndex(multilingual ? {} : undefined, false)
    return { mini, quick: quickIndex(mini, joined, multilingual) }
  }
  const allQueued = () => queued.every(Boolean)
  /** the CJK words are in the full index */
  const cjkInNow = () => {
    if (cjkIn) return
    cjkIn = true
    for (const staged of cjkTerms.splice(0)) final!.quick.addCjkTerms(staged)
    // a CJK word looked up before was not indexed yet
    final!.forget()
    // every part staged: its text is no longer needed
    for (const part of parts) part.docs = []
    cjkWords.resolve()
  }
  /** for a query with CJK, once every part's CJK words are staged: joined, in slices */
  const cjkDone = () => {
    if (!final || cjkIn || cjkJoining || !cjkWanted) return
    if (!allQueued() || parts.some((part) => !part.cjk)) return
    if (!multilingual) return cjkInNow()
    cjkJoining = true
    void inSlices(joined.joinCjk()).then(cjkInNow)
  }
  /** the full index, once every part's words are joined; `sliced` unless a search waits */
  const finish = (sliced: boolean) => {
    if (final || !allQueued() || parts.some((part) => !part.words)) return
    if (!filling) {
      const { mini, quick } = newIndex()
      filling = {
        steps: quick.fill(ids),
        done: () => {
          if (final) return
          const forget = memoizeTerms(mini)
          quick.lookUp()
          final = { mini, quick, forget }
          words.resolve()
          askCjk()
          cjkDone()
        },
      }
      if (sliced) void inSlices(filling.steps).then(filling.done)
    }
    if (!sliced) {
      atOnce(filling.steps)
      filling.done()
    }
  }
  const joinWords = (part: Part, staged: StagedWords, sliced: boolean) => {
    if (part.words) return
    part.words = true
    joined.addWords(staged, part.numbers)
    finish(sliced)
  }
  const joinCjk = (part: Part, staged: StagedCjk) => {
    if (part.cjk) return
    part.cjk = true
    if (multilingual) joined.addCjk(staged)
    else cjkTerms.push(staged)
    cjkDone()
  }
  function* stageWords(part: Part): Generator<void, StagedWords> {
    const stager = new Stager()
    for (let i = 0; i < part.numbers.length; i++) {
      stager.add(text(part, i), part.numbers[i]!)
      yield
    }
    return stager.packWords()
  }
  function* stageCjk(part: Part): Generator<void, StagedCjk> {
    const stager = new Stager()
    for (let i = 0; i < part.numbers.length; i++) {
      stager.cjk(text(part, i), part.numbers[i]!)
      yield
    }
    return stager.packCjk()
  }
  /** the workers stage the CJK words: for a query with CJK, or once the full index is in */
  const askCjk = () => {
    for (const part of parts) {
      const ask = part.askCjk
      part.askCjk = undefined
      ask?.()
    }
  }
  /** the main thread's parts, their words first, their CJK words once a query has CJK */
  let pumping = false
  const pump = async () => {
    if (pumping) return
    pumping = true
    try {
      for (;;) {
        const part =
          onMain.find((each) => !each.words) ??
          (cjkWanted ? onMain.find((each) => !each.cjk) : undefined)
        if (!part) return
        if (!part.words) joinWords(part, await inSlices(stageWords(part)), true)
        else joinCjk(part, await inSlices(stageCjk(part)))
      }
    } finally {
      pumping = false
    }
  }
  const toMain = (part: Part) => {
    if (!onMain.includes(part)) onMain.push(part)
    void pump()
  }
  /** a source's search data is in: its templates go to be staged, a request at a time */
  const arrive = (s: number, resources: SearchResources) => {
    if (queued[s]) return
    queued[s] = true
    came[s] = resources
    const { numbers } = sources[s]!
    for (const name of styleWords(
      numbers.map((i) => metas[i]!),
      resources,
    ))
      styles.add(name)
    const pieces = pool ? Math.ceil(numbers.length / REQUEST_TEMPLATES) : 1
    const size = Math.ceil(numbers.length / pieces)
    for (let at = 0; at < numbers.length; at += size) {
      const part: Part = { numbers: numbers.slice(at, at + size), resources, docs: [] }
      parts.push(part)
      if (!pool) {
        onMain.push(part)
        continue
      }
      const docs = part.numbers.map((_, i) => text(part, i))
      const reply = pool.stage({ docs, numbers: part.numbers })
      reply.words.then(
        (staged) => joinWords(part, staged, true),
        () => toMain(part),
      )
      part.askCjk = () =>
        void reply.cjk().then(
          (staged) => joinCjk(part, staged),
          () => toMain(part),
        )
    }
    if (cjkWanted || final) askCjk()
    if (allQueued()) pool?.close()
    // a search without `prepare` stages at once (`index`)
    if (started) void pump()
    finish(true)
    cjkDone()
  }
  const failed = (error: unknown) => {
    words.reject(error)
    cjkWords.reject(error)
  }
  const start = () => {
    if (started) return
    started = true
    pool = multilingual ? offThread(metas.length) : null
    sources.forEach(({ resources }, s) => {
      if (resources instanceof Promise) resources.then((value) => arrive(s, value), failed)
      else arrive(s, resources)
    })
  }
  /** the index for a query, built at once if need be */
  const index: Indexes = (cjk) => {
    if (!final) {
      sources.forEach((_, s) => {
        if (!came[s]) throw new Error('The search data is still loading.')
        arrive(s, came[s])
      })
      for (const part of parts) if (!part.words) joinWords(part, atOnce(stageWords(part)), false)
      finish(false)
    }
    if (cjk && !cjkIn) {
      cjkWanted = true
      for (const part of parts) if (!part.cjk) joinCjk(part, atOnce(stageCjk(part)))
      if (multilingual) atOnce(joined.joinCjk())
      cjkInNow()
    }
    return final!.mini
  }
  const prepare = async (query: string) => {
    start()
    if (CJK_RE.test(query) && !cjkWanted) {
      cjkWanted = true
      askCjk()
      void pump()
      cjkDone()
    }
    await words.promise
    if (CJK_RE.test(query)) await cjkWords.promise
  }
  // the query expansion of the search data in so far, in the sources' order, with the lexicons added since
  const extensions: Lexicon[] = []
  const tables = new Set<object>()
  let current: { engine: TemplateSearch; tables: number } | undefined
  const engine = () => {
    for (const resources of came)
      for (const table of [resources?.lexicon, resources?.categoryTerms])
        if (table) tables.add(table)
    if (current?.tables !== tables.size) {
      const merged: SearchResources = { lexicon: {}, categoryTerms: {} }
      const copied = new Set<object>()
      for (const resources of came)
        for (const key of ['lexicon', 'categoryTerms'] as const) {
          const table = resources?.[key]
          if (table && !copied.has(table)) Object.assign(merged[key]!, table)
          if (table) copied.add(table)
        }
      const fresh = searcher(index, multilingual ? merged : undefined, prepare, styles)
      for (const lexicon of extensions) fresh.extend(lexicon)
      current = { engine: fresh, tables: tables.size }
    }
    return current.engine
  }
  return {
    loaded,
    prepare,
    extend: (lexicon) => {
      extensions.push(lexicon)
      current?.engine.extend(lexicon)
    },
    search: (query) => engine().search(query),
    unknownWords: (query) => engine().unknownWords(query),
  }
}

/**
 * Same engine, indexed when a query needs it (`arriving`): a first search stages the
 * catalogue's words in Web Workers, or on the main thread in slices, never freezing typing.
 */
export function lazyTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
  offThread: StageOffThread = stageInWorkers,
): TemplateSearch {
  return arriving(metas, [{ resources: resources ?? {} }], !!resources, offThread)
}

/**
 * Same engine, from search data still loading a category at a time (`arriving`): each
 * category is staged as soon as its data is in.
 */
export function arrivingTemplateSearch(
  metas: TemplateMeta[],
  sources: SearchSource[],
  offThread: StageOffThread = stageInWorkers,
): TemplateSearch & { loaded: Promise<void> } {
  return arriving(metas, sources, true, offThread)
}
