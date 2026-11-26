// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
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
  type Packed,
  type Postings,
  type SearchExtra,
  type SearchResources,
  type StageReply,
  type StageRequest,
  type StagedCjk,
  type StagedWords,
} from './stage'
export { foldDiacritics } from './lexicon-shards.mjs'
export { indexTokens, isCodedCjk, tokenize, wordLength } from './stage'
export type { SearchResources } from './stage'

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
/** a word's documents by field: field number → document number → occurrences */
type TermData = Map<number, Map<number, number>>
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
  set: (term: string, data: TermData | Postings) => void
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

/** the data MiniSearch would hold for a word: fields and documents in the same order */
function termData(postings: Postings): TermData {
  const data: TermData = new Map()
  for (const part of Array.isArray(postings) ? postings : [postings])
    for (let i = 0; i < part.length; i += 3) {
      let docs = data.get(part[i + 1]!)
      if (!docs) data.set(part[i + 1]!, (docs = new Map()))
      docs.set(part[i]!, part[i + 2]!)
    }
  return data
}

/**
 * Adds a packed part's keys to `lists` in its order, each with its occurrences: a key
 * already there (from an earlier part, so earlier documents) gets them after its own, as
 * one more piece of its list; `added` is told each new key.
 */
function addPart<K>(
  lists: Map<K, Postings>,
  { keys, postings, offsets }: Packed<K>,
  added?: (key: K) => void,
) {
  for (let k = 0; k < keys.length; k++) {
    const key = keys[k]!
    const more = postings.subarray(offsets[k]!, offsets[k + 1]!)
    const list = lists.get(key)
    if (!list) {
      lists.set(key, more)
      added?.(key)
    } else if (Array.isArray(list)) list.push(more)
    else lists.set(key, [list, more])
  }
}

/**
 * Indexes like `MiniSearch.add`, into the same index, at a fraction of the cost
 * (`lazyTemplateSearch`). MiniSearch adds each occurrence of a word on its own: a walk
 * down the radix tree and three map updates, 3.2 million times for the catalogue, with
 * a set of each field's words to count them. Here the documents' words are staged
 * (`Stager`, stage.ts: each word's occurrences in a plain list, `Postings`), on the main
 * thread or in Web Workers, a part of the catalogue each; the parts are joined in
 * document order, and the words go into the tree only once all documents are in
 * (`addWords`), in the order they first occurred, which gives the tree the same shape. A
 * word's data is built from its list when a search first looks it up, with its fields
 * and documents in MiniSearch's order: a search reads a handful of words, never most of
 * the 2.9 million (word, field, document) entries.
 *
 * With the multilingual data loaded (`cjkBeside`), the coded CJK words are kept in a hash
 * map beside the tree and only ever looked up whole: they are one or two characters,
 * which never match as a prefix or with a typo (`createIndex`). A prefix (`unknownWords`
 * asks whether a word has any match) finds the word and the bigrams it starts. Without
 * that data a CJK word is a prefix whose matches score in the tree's order: the words go
 * into the tree.
 */
function quickIndex(mini: MiniSearch<IndexedTemplate>, cjkBeside: boolean) {
  const inner = mini as unknown as MiniSearchInternals
  const tree = inner._index
  /** CJK words by their number (`cjkPairKey`) */
  const cjk = new Map<number, Postings>()
  /** a CJK character → the bigrams it starts */
  const bigrams = new Map<number, number[]>()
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
  const built = new WeakMap<Postings, TermData>()
  const data = (value: TermData | Postings | undefined) => {
    if (!value || value instanceof Map) return value
    let out = built.get(value)
    if (!out) built.set(value, (out = termData(value)))
    return out
  }
  return {
    /**
     * Adds the documents (`ids`, numbered from 0) and their words without CJK, staged in
     * `parts` in document order, then puts the words into the tree.
     */
    addWords(ids: string[], parts: StagedWords[]) {
      const staged = new Map<string, Postings>()
      let doc = 0
      for (const part of parts) {
        for (let at = 0; at < part.lengths.length; at += FIELDS.length, doc++) {
          const id = inner.addDocumentId(ids[doc]!)
          inner.saveStoredFields(id, { id: ids[doc]! } as IndexedTemplate)
          for (let field = 0; field < FIELDS.length; field++)
            inner.addFieldLength(id, field, inner._documentCount - 1, part.lengths[at + field]!)
        }
        addPart(staged, part)
      }
      for (const [term, list] of staged) tree.set(term, list)
    },
    /**
     * Adds the CJK words of every document to an index built without them, staged in
     * `parts` in document order: the same words, occurrences and order as the full index
     * would hold.
     */
    addCjk(parts: StagedCjk[]) {
      for (const part of parts) {
        if (cjkBeside) {
          addPart(cjk, part, (key) => {
            if (key < 0x10000) return
            const first = Math.floor(key / 0x10000) - 1
            bigrams.set(first, [...(bigrams.get(first) ?? []), key])
          })
          continue
        }
        const { keys, postings, offsets } = part
        for (let k = 0; k < keys.length; k++) {
          const term = cjkWord(keys[k]!)
          for (let i = offsets[k]!; i < offsets[k + 1]!; i += 3)
            for (let n = 0; n < postings[i + 2]!; n++)
              inner.addTerm(postings[i + 1]!, postings[i]!, term)
        }
      }
    },
    /** builds a word's data when a search looks it up; after `memoizeTerms` */
    lookUp() {
      const { get, atPrefix, fuzzyGet } = tree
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
          [...(fuzzyGet.call(tree, term, maxDistance) as Map<string, [Postings, number]>)].map(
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

/**
 * Stages a catalogue's words off the main thread, a part of it each, in document order:
 * the words without CJK, then the CJK words. Null when it stages none.
 */
export type StageOffThread = (
  metas: TemplateMeta[],
  resources: SearchResources,
) => { words: Promise<StagedWords[]>; cjk: Promise<StagedCjk[]> } | null

/** templates a staging worker takes at least: below it a worker's start costs more than it saves */
const WORKER_TEMPLATES = 1500
/** staging workers at most, beside the main thread */
const MAX_WORKERS = 8

/** the catalogue in `count` parts of consecutive documents, each with its own search data */
export function stageRequests(
  metas: TemplateMeta[],
  resources: SearchResources,
  count: number,
): StageRequest[] {
  const size = Math.ceil(metas.length / count)
  const requests: StageRequest[] = []
  for (let start = 0; start < metas.length; start += size) {
    const part = metas.slice(start, start + size)
    const extras: Record<string, SearchExtra> = {}
    for (const { id } of part) {
      const extra = resources.extras?.[id]
      if (extra) extras[id] = extra
    }
    requests.push({ metas: part, extras, styleWords: resources.styleWords ?? {}, start })
  }
  return requests
}

/** one staging worker's two answers; it ends after the second */
function stageWorker(request: StageRequest) {
  const worker = new Worker(new URL('./stage.worker.ts', import.meta.url), {
    type: 'module',
    name: 'template-search',
  })
  const failed = new Promise<never>((_, reject) => {
    worker.onerror = (event) => {
      event.preventDefault()
      worker.terminate()
      reject(new Error(`Template search worker: ${event.message}`))
    }
  })
  const answer = <T>(pick: (reply: StageReply) => T | undefined) =>
    Promise.race([
      failed,
      new Promise<T>((resolve) =>
        worker.addEventListener('message', ({ data }: MessageEvent<StageReply>) => {
          const value = pick(data)
          if (value) resolve(value)
        }),
      ),
    ])
  const words = answer((reply) => ('words' in reply ? reply.words : undefined))
  const cjk = answer((reply) => ('cjk' in reply ? reply.cjk : undefined))
  void cjk.then(
    () => worker.terminate(),
    () => undefined,
  )
  worker.postMessage(request)
  return { words, cjk }
}

/**
 * Web Workers stage the catalogue's words (`StageOffThread`), up to `MAX_WORKERS`, each
 * at least `WORKER_TEMPLATES`: the main thread stays free, and on a machine with free
 * cores the parts are staged at once. None outside a browser page.
 */
const stageInWorkers: StageOffThread = (metas, resources) => {
  if (typeof Worker !== 'function' || typeof document === 'undefined') return null
  const count = Math.min(
    MAX_WORKERS,
    Math.max(1, (navigator.hardwareConcurrency || 2) - 1),
    Math.floor(metas.length / WORKER_TEMPLATES),
  )
  if (count < 1) return null
  const parts = stageRequests(metas, resources, count).map(stageWorker)
  return {
    words: Promise.all(parts.map((part) => part.words)),
    cjk: Promise.all(parts.map((part) => part.cjk)),
  }
}

/**
 * Same engine, indexed when a query needs it: `prepare` stages the catalogue's words in
 * Web Workers (`stageInWorkers`), or on the main thread in slices of time that yield to
 * the event loop, since building the full multilingual index takes a second or more,
 * which would freeze typing. The index starts without the CJK words (half of the
 * catalogue's); the first query with CJK adds them, and the index then answers every
 * query. `search` without `prepare` indexes synchronously.
 */
export function lazyTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
  offThread: StageOffThread = stageInWorkers,
): TemplateSearch {
  const ids = metas.map((meta) => meta.id)
  let docs: IndexedTemplate[] | undefined
  const doc = (i: number) =>
    (docs ??= metas.map((m) => toIndexed(m, resources?.extras?.[m.id], resources?.styleWords)))[i]!
  const mini = createIndex(resources, false)
  const quick = quickIndex(mini, !!resources)
  const stager = new Stager()
  // documents staged on this thread, for words without CJK and for CJK words
  let words = 0
  let cjkWords = 0
  /** set once the words without CJK are in the index */
  let forget: (() => void) | undefined
  let cjkIn = false
  const putWords = (parts: StagedWords[]) => {
    quick.addWords(ids, parts)
    forget = memoizeTerms(mini)
    quick.lookUp()
  }
  const putCjk = (parts: StagedCjk[]) => {
    quick.addCjk(parts)
    cjkIn = true
    // a CJK word looked up before was not indexed yet
    forget!()
  }
  const stageWords = (to: number) => {
    for (; words < to; words++) stager.add(doc(words), words)
    if (words === metas.length && !forget) putWords([stager.packWords()])
  }
  const stageCjk = (to: number) => {
    for (; cjkWords < to; cjkWords++) stager.cjk(doc(cjkWords), cjkWords)
    if (cjkWords === metas.length && !cjkIn) putCjk([stager.packCjk()])
  }
  const index: Indexes = (cjk) => {
    if (!forget) stageWords(metas.length)
    if (cjk && !cjkIn) stageCjk(metas.length)
    return mini
  }
  let off: ReturnType<StageOffThread> | undefined
  const prepare = async (query: string) => {
    const cjk = CJK_RE.test(query)
    if (off === undefined) {
      off = resources ? offThread(metas, resources) : null
      // a part that fails is staged here instead (below)
      void off?.words.catch(() => undefined)
      void off?.cjk.catch(() => undefined)
    }
    if (off) {
      try {
        const parts = await off.words
        if (!forget) putWords(parts)
        if (!cjk) return
        const cjkParts = await off.cjk
        if (!cjkIn) putCjk(cjkParts)
        return
      } catch {
        off = null
      }
    }
    while (!forget || (cjk && !cjkIn)) {
      await nextTask()
      const end = performance.now() + SLICE_MS
      do {
        if (!forget) stageWords(words + 1)
        else if (cjk && !cjkIn) stageCjk(cjkWords + 1)
        else break
      } while (performance.now() < end)
    }
  }
  return searcher(index, resources, prepare, styleWords(metas, resources))
}
