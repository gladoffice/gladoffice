// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import MiniSearch from 'minisearch'
import type { TemplateMeta } from '../types'
import { CJK_RE, foldDiacritics } from './lexicon-shards.mjs'
import { QUERY_STOPWORDS, queryExpansion, type Lexicon, type Slot } from './expand'
export { foldDiacritics } from './lexicon-shards.mjs'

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

function cjkTokens(run: string): string[] {
  const tokens: string[] = []
  for (let i = 0; i < run.length; i++) {
    tokens.push(run[i])
    if (i + 1 < run.length) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

// Thai, Lao, Myanmar and Khmer write without spaces between words
const SEA_RE = /[฀-໿က-႟ក-៿]/
const SEA_RUN_RE = /([฀-໿က-႟ក-៿]+)/

const segmenters = new Map<string, Intl.Segmenter | null>()
function seaWords(run: string): string[] {
  const lang = /[฀-๿]/.test(run) ? 'th' : /[຀-໿]/.test(run) ? 'lo' : /[က-႟]/.test(run) ? 'my' : 'km'
  if (!segmenters.has(lang))
    segmenters.set(
      lang,
      typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(lang, { granularity: 'word' })
        : null,
    )
  const seg = segmenters.get(lang)
  if (!seg) return cjkTokens(run) // no segmenter: unigrams + bigrams still match substrings
  return [...seg.segment(run)].filter((s) => s.isWordLike).map((s) => s.segment)
}

const CJK_SPLIT_RE = /([぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+)/

/** the words of a run without CJK, appended to `tokens` */
function otherTokens(part: string, tokens: string[]) {
  for (const sub of part.split(SEA_RUN_RE)) {
    if (!sub) continue
    if (SEA_RE.test(sub)) tokens.push(...seaWords(sub))
    else
      tokens.push(
        ...foldDiacritics(sub.toLowerCase())
          .split(/[\s\-–—_,.;:!?'"()[\]{}/\\|@#$%^&*+=<>~`\x80-\x9f]+/)
          .filter(Boolean),
      )
  }
}

export function tokenize(text: string): string[] {
  const tokens: string[] = []
  // split into CJK runs and non-CJK runs
  for (const part of text.split(CJK_SPLIT_RE)) {
    if (!part) continue
    if (CJK_RE.test(part)) tokens.push(...cjkTokens(part))
    else otherTokens(part, tokens)
  }
  return tokens
}

/** a CJK bigram (`cjkTokens`) as a number; a unigram is its character code */
const cjkPairKey = (run: string, i: number) =>
  0x10000 * (run.charCodeAt(i) + 1) + run.charCodeAt(i + 1)

/**
 * `tokenize` for an index without CJK words (`quickIndex`): the words without CJK, and
 * how many different CJK words there are, counted by their character codes without
 * making a string of each.
 */
function wordsBesideCjk(text: string): { words: string[]; cjk: number } {
  const words: string[] = []
  let cjk: Set<number> | undefined
  for (const part of text.split(CJK_SPLIT_RE)) {
    if (!part) continue
    if (!CJK_RE.test(part)) {
      otherTokens(part, words)
      continue
    }
    cjk ??= new Set()
    for (let i = 0; i < part.length; i++) {
      cjk.add(part.charCodeAt(i))
      if (i + 1 < part.length) cjk.add(cjkPairKey(part, i))
    }
  }
  return { words, cjk: cjk?.size ?? 0 }
}

/**
 * The index stores each CJK character as four C1 control characters (U+0080–U+009F,
 * which `tokenize` never leaves in a word): its offset from U+3040 in base 32. The
 * radix tree compares a key's first character with every child of a node in turn, and
 * the thousands of different CJK characters that start the catalogue's unigrams and
 * bigrams made the root node thousands of children wide: indexing took seconds, three
 * times longer in Safari (JavaScriptCore), which also allocates a string for each
 * non-Latin-1 character it compares. Coded, no node has more than 32 CJK children.
 * Lengths are four times the characters', so the prefix-match weight (length over
 * length plus 0.3 x distance) is unchanged.
 */
const CJK_CODE_LENGTH = 4
const CJK_CODED_RE = /^[\x80-\x9f]/

function codeCjk(token: string): string {
  if (!CJK_RE.test(token[0]!)) return token
  let out = ''
  for (let i = 0; i < token.length; i++) {
    const o = token.charCodeAt(i) - 0x3040
    out += String.fromCharCode(
      0x80 + ((o >> 15) & 31),
      0x80 + ((o >> 10) & 31),
      0x80 + ((o >> 5) & 31),
      0x80 + (o & 31),
    )
  }
  return out
}

/** the index's tokens: `tokenize`, with CJK words coded */
export const indexTokens = (text: string): string[] => tokenize(text).map(codeCjk)

/** whether an index token is a coded CJK word (`indexTokens`) */
export const isCodedCjk = (term: string): boolean => CJK_CODED_RE.test(term)

/** characters of the word a token stands for */
export const wordLength = (term: string) =>
  CJK_CODED_RE.test(term) ? term.length / CJK_CODE_LENGTH : term.length

interface SearchExtra {
  /** descriptions in every locale (stored as word bags) */
  d?: string[]
  /** i18n tags (all locales) */
  t?: string[]
  /** on-canvas text excerpt (≤200 chars) */
  x?: string
  /** derived English facet keywords */
  f?: string[]
  /** English names of its styles and looks (template-semantics.md, Styles and looks) */
  s?: string[]
  /** English names of its use cases (template-semantics.md, Uses) */
  u?: string[]
}

export interface SearchResources {
  extras?: Record<string, SearchExtra>
  /** category id → synonyms in many languages */
  categoryTerms?: Record<string, string[]>
  /** concept (English) → terms in many languages */
  lexicon?: Record<string, string[]>
  /** style id → its English keywords and tag words, searched with a low weight */
  styleWords?: Record<string, string>
}

interface IndexedTemplate {
  id: string
  names: string
  tagsText: string
  category: string
  facets: string
  styles: string
  uses: string
  styleWords: string
  descriptions: string
  text: string
  author: string
}

function toIndexed(
  meta: TemplateMeta,
  extra?: SearchExtra,
  styleWords?: Record<string, string>,
): IndexedTemplate {
  const names = [meta.name]
  const tags = [...meta.tags]
  const descriptions = [meta.description ?? '']
  for (const loc of Object.values(meta.i18n ?? {})) {
    if (loc.name) names.push(loc.name)
    if (loc.tags) tags.push(...loc.tags)
    if (loc.description) descriptions.push(loc.description)
  }
  if (extra?.t) tags.push(...extra.t)
  if (extra?.d) descriptions.push(...extra.d)
  return {
    id: meta.id,
    names: names.join(' '),
    tagsText: tags.join(' '),
    category: meta.category.replace(/-/g, ' '),
    facets: (extra?.f ?? []).join(' '),
    styles: (extra?.s ?? []).join(' '),
    uses: (extra?.u ?? []).join(' '),
    // one line per style, so a phrase never spans two of them
    styleWords: (meta.styles ?? []).flatMap((id) => styleWords?.[id] ?? []).join('\n'),
    descriptions: descriptions.join(' '),
    text: extra?.x ?? '',
    author: meta.author ?? '',
  }
}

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

const FIELDS = [
  'names',
  'tagsText',
  'category',
  'facets',
  'styles',
  'uses',
  'styleWords',
  'descriptions',
  'text',
  'author',
]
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
    fields: FIELDS,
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

const CJK_RUN_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/g

/** a field's coded CJK words, as `indexTokens` gives them, in the same order */
const cjkIndexTokens = (text: string): string[] =>
  (text.match(CJK_RUN_RE) ?? []).flatMap((run) => cjkTokens(run).map(codeCjk))

/**
 * A word's occurrences until it is first looked up: (document, field, count) triples in
 * the order MiniSearch would add them (`quickIndex`).
 */
type Postings = number[]

/** the data MiniSearch would hold for a word: fields and documents in the same order */
function termData(postings: Postings): TermData {
  const data: TermData = new Map()
  for (let i = 0; i < postings.length; i += 3) {
    let docs = data.get(postings[i + 1]!)
    if (!docs) data.set(postings[i + 1]!, (docs = new Map()))
    docs.set(postings[i]!, postings[i + 2]!)
  }
  return data
}

/**
 * Indexes like `MiniSearch.add`, into the same index, at a fraction of the cost
 * (`lazyTemplateSearch`). MiniSearch adds each occurrence of a word on its own: a walk
 * down the radix tree and three map updates, 3.2 million times for the catalogue, with
 * a set of each field's words to count them. Here a field's words are counted in one
 * map, each word's occurrences are appended to a plain list (`Postings`), and the words go
 * into the tree only once all documents are in (`finish`), in the order they first
 * occurred, which gives the tree the same shape. A word's data is built from its list
 * when a search first looks it up, with its fields and documents in MiniSearch's order:
 * a search reads a handful of words, never most of the 2.9 million (word, field,
 * document) entries.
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
  /** words without CJK, until `finish` */
  const staged = new Map<string, Postings>()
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
    if (!Array.isArray(value)) return value
    let out = built.get(value)
    if (!out) built.set(value, (out = termData(value)))
    return out
  }
  const occur = (list: Postings, doc: number, field: number, count: number) => {
    const n = list.length
    if (n && list[n - 3] === doc && list[n - 2] === field) list[n - 1] += count
    else list.push(doc, field, count)
  }
  return {
    /** `MiniSearch.add`, its words kept aside until `finish` */
    add(doc: IndexedTemplate) {
      const id = inner.addDocumentId(doc.id)
      inner.saveStoredFields(id, doc)
      for (const field of FIELDS) {
        const fieldId = inner._fieldIds[field]!
        const { words, cjk } = wordsBesideCjk(doc[field as keyof IndexedTemplate])
        // `otherTokens` lowercases every word that has case: each is its own term
        // (`processTerm`), and a word already in this field ends its list
        let different = cjk
        for (const word of words) {
          let list = staged.get(word)
          if (!list) staged.set(word, (list = []))
          const n = list.length
          if (n && list[n - 3] === id && list[n - 2] === fieldId) list[n - 1]++
          else {
            list.push(id, fieldId, 1)
            different++
          }
        }
        inner.addFieldLength(id, fieldId, inner._documentCount - 1, different)
      }
    },
    /** puts the words into the tree, once every document is added */
    finish() {
      for (const [term, list] of staged) tree.set(term, list)
      staged.clear()
    },
    /**
     * Adds the CJK words of a document (by its number) to an index built without them:
     * the same words, occurrences and order as the full index would hold.
     */
    addCjk(doc: IndexedTemplate, id: number) {
      for (const field of FIELDS) {
        const fieldId = inner._fieldIds[field]!
        const text = doc[field as keyof IndexedTemplate]
        if (!cjkBeside) {
          for (const term of cjkIndexTokens(text)) inner.addTerm(fieldId, id, term)
          continue
        }
        // the words of `cjkTokens`, in its order, by their numbers
        const add = (key: number, first?: number) => {
          let list = cjk.get(key)
          if (!list) {
            cjk.set(key, (list = []))
            if (first !== undefined) bigrams.set(first, [...(bigrams.get(first) ?? []), key])
          }
          occur(list, id, fieldId, 1)
        }
        for (const [run] of text.matchAll(CJK_RUN_RE))
          for (let i = 0; i < run.length; i++) {
            add(run.charCodeAt(i))
            if (i + 1 < run.length) add(cjkPairKey(run, i), run.charCodeAt(i))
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
 * Same engine, indexed when a query needs it: `prepare` indexes in slices of time that
 * yield to the event loop, since building the full multilingual index takes a second or
 * more, which would freeze typing on the main thread. The index starts without the CJK
 * words (half of the catalogue's); the first query with CJK adds them, and the index then
 * answers every query. `search` without `prepare` indexes synchronously.
 */
export function lazyTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
): TemplateSearch {
  const docs = metas.map((m) => toIndexed(m, resources?.extras?.[m.id], resources?.styleWords))
  const mini = createIndex(resources, false)
  const quick = quickIndex(mini, !!resources)
  let forget: (() => void) | undefined
  // documents whose words without CJK, and whose CJK words, are indexed
  let words = 0
  let cjkWords = 0
  const addWords = (to: number) => {
    for (; words < to; words++) quick.add(docs[words]!)
    if (words === docs.length && !forget) {
      quick.finish()
      forget = memoizeTerms(mini)
      quick.lookUp()
    }
  }
  const addCjk = (to: number) => {
    for (; cjkWords < to; cjkWords++) quick.addCjk(docs[cjkWords]!, cjkWords)
    // a CJK word looked up before was not indexed yet
    if (cjkWords === docs.length) forget!()
  }
  const index: Indexes = (cjk) => {
    addWords(docs.length)
    if (cjk && cjkWords < docs.length) addCjk(docs.length)
    return mini
  }
  const prepare = async (query: string) => {
    const cjk = CJK_RE.test(query)
    while (words < docs.length || (cjk && cjkWords < docs.length)) {
      await nextTask()
      const end = performance.now() + SLICE_MS
      do {
        if (words < docs.length) addWords(words + 1)
        else if (cjk && cjkWords < docs.length) addCjk(cjkWords + 1)
        else break
      } while (performance.now() < end)
    }
  }
  return searcher(index, resources, prepare, styleWords(metas, resources))
}
