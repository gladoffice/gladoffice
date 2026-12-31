// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import MiniSearch from 'minisearch'
import { atOnce, inSlices } from '@gladoffice/platform/slices'
import type { TemplateMeta } from '../types'
import { CJK_RE, foldDiacritics } from './lexicon-shards.mjs'
import { LATIN_LANGS, QUERY_STOPWORDS, queryExpansion, type Lexicon, type Slot } from './expand'
import { stopWord } from '@gladoffice/i18n/search-rank'
import {
  CJK_CODE_LENGTH,
  CJK_CODED_RE,
  FIELDS,
  Stager,
  styleWords,
  codeCjk,
  indexTokens,
  toIndexed,
  tokenize,
  wordLength,
  type IndexedTemplate,
  type SearchResources,
  type StagedCjk,
} from './stage'
import { Joined, sortDocuments, type TermData } from './joined'
import { treeFiller } from './fill-tree'
import { decodeWords, decodeCjk, idsFingerprint } from './staged-file.mjs'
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
  /** stores `data` as the data of `term`: a joined word's number until a search reads it */
  set: (term: string, data: TermData | number) => void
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
 * stage-core.mjs) into posting lists at build time or from the text fallback.
 * `Joined` collects the lists as each category arrives. Once all documents are in,
 * `fill` inserts the words by first document in the scope, then by key order in its
 * category. A word's data is built from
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
    const codes: number[] = []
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
  const built = new Map<number, TermData>()
  const data = (value: TermData | number | undefined) => {
    if (typeof value !== 'number') return value
    let out = built.get(value)
    if (!out) built.set(value, (out = joined.data(value)))
    return out
  }
  return {
    /**
     * Adds the scope's documents (`ids`, numbered from 0) with their field lengths, then
     * the words in `Joined.ordered` order, yielding between batches (`inSlices`).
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
      // as `tree.set`, finding a wide node's children by first character (fill-tree.ts)
      const set = treeFiller(tree._tree)
      for (let i = 0; i < words.length; i++) {
        set(words[i]![0], words[i]![1])
        if (i % 1024 === 1023) yield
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
          return list !== undefined
            ? [[word === key ? prefix : cjkWord(word), data(list)!] as [string, TermData]]
            : []
        })
      }
      tree.fuzzyGet = (term, maxDistance) =>
        new Map(
          [...(fuzzyGet.call(tree, term, maxDistance) as Map<string, [number, number]>)].map(
            ([word, [value, distance]]) => [word, [data(value), distance]],
          ),
        )
    },
  }
}

/** a query of this many words tells a topic, not a name or a kind */
const TOPIC_WORDS = 4
/** a topic with fewer results than this gets the templates near it after them */
const TOPIC_HITS = 8
/** a word more templates than this share of them have tells no subject */
const COMMON_SHARE = 0.05
/** a piece of a Korean word: 자 of 자료 (material) is a ruler in the lexicon */
const SYLLABLE = /^\p{Script=Hangul}$/u
/** two letters are mostly a function word: "me" is sesame in the lexicon, but "ai" is a tag */
const TWO_LETTERS = /^[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{1,2}$/u
/** where a word outside the lexicon tells a template's subject; names are full of function words */
const SUBJECT_FIELDS = ['tagsText', 'uses']
const SENTENCE_LANGS = ['en', ...LATIN_LANGS]

/** the index for a query: with the CJK words when the query has CJK */
type Indexes = (cjk: boolean) => MiniSearch<IndexedTemplate>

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
  const hitsIn = (mini: MiniSearch<IndexedTemplate>, parts: Slot[]) =>
    mini.search({
      combineWith: 'AND',
      queries: parts.map((part) => slotQuery(part, namesStyle(part) ? STYLE_FIELDS : undefined)),
    } as never)
  const idsIn = (mini: MiniSearch<IndexedTemplate>, parts: Slot[]) =>
    hitsIn(mini, parts).map((r) => r.id as string)

  function matching(mini: MiniSearch<IndexedTemplate>, slots: Slot[]): string[] {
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
  }

  /**
   * The templates near a topic told in a sentence (editors/design.md, Templates › A topic in a
   * sentence), nearest first: each word counts by how few templates have it. A style and a
   * category named stay conditions. All of them, because the gallery filters them afterwards.
   */
  const nearest = (mini: MiniSearch<IndexedTemplate>, slots: Slot[]): string[] => {
    const scores = new Map<string, number>()
    const subjects = new Set<string>()
    const conditions: Set<string>[] = []
    const inCategory = new Set<string>()
    for (const part of slots) {
      if (SYLLABLE.test(part.text)) continue
      const inLexicon = part.concepts.length > 1
      if (!inLexicon && stopWord(part.text, SENTENCE_LANGS)) continue
      if (namesCategory(part)) {
        // a template has one category: of two named, either will do
        for (const { id } of mini.search(slotQuery(part, ['category']))) inCategory.add(id)
        conditions.push(inCategory)
        continue
      }
      const hits = hitsIn(mini, [part])
      if (namesStyle(part)) conditions.push(new Set(hits.map((r) => r.id as string)))
      if (!hits.length) continue
      const weight = Math.log(mini.documentCount / hits.length)
      // a word in the name or the tags says more than one deep in the text or a typo away
      for (const { id, score } of hits)
        scores.set(id, (scores.get(id) ?? 0) + weight * Math.sqrt(score / hits[0]!.score))
      if (hits.length > mini.documentCount * COMMON_SHARE) continue
      // a word the lexicon does not know may be a typo or another language's function word
      const exact = {
        fields: SUBJECT_FIELDS,
        fuzzy: false,
        prefix: false,
        combineWith: 'AND',
      } as const
      for (const { id } of inLexicon && !TWO_LETTERS.test(part.text)
        ? hits
        : mini.search(part.text, exact))
        subjects.add(id)
    }
    return [...subjects]
      .filter((id) => conditions.every((ids) => ids.has(id)))
      .sort((a, b) => scores.get(b)! - scores.get(a)!)
  }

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
      const found = matching(mini, slots)
      return slots.length >= TOPIC_WORDS && found.length < TOPIC_HITS
        ? [...new Set([...found, ...nearest(mini, slots)])]
        : found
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

/** A category's data, with its text available on demand if a prebuilt file fails. */
export interface SearchSource {
  /** The category this source covers. Omit it for a source covering the whole scope. */
  category?: string
  resources: SearchResources | Promise<SearchResources>
  text?: () => Promise<SearchResources>
}

interface SearchPart {
  numbers: number[]
  resources?: SearchResources
  loadText?: SearchSource['text']
  fileNumbers?: number[]
  /** its words file's build (`buildFingerprint`), which its CJK file must carry too */
  fileBuild?: string
  cjkFile?: () => Promise<Uint8Array>
  docs: IndexedTemplate[]
  words?: Generator<void, void>
  cjk?: Generator<void, void>
  cjkIn?: boolean
  loadingCjk?: Promise<void>
}

/**
 * A file's postings use category-local document numbers, which `Joined` maps to the scope's
 * (`numbers`) as it joins them: the file must have one document per number.
 */
function checkCount(part: { docs: number }, numbers: number[]) {
  if (part.docs !== numbers.length) throw new Error('Template search document count changed')
}

/**
 * Joins each source's prebuilt words as they arrive, mapping its postings to the scope's
 * document order. A missing or unusable file is staged from that source's text in slices.
 * `loaded` settles when every source's word data has arrived or one has failed.
 * `prepare(query)` fills the tree and waits for the words the query needs. Only a CJK
 * query needs the separate CJK postings, so other queries skip their download and join.
 * A search without `prepare` finishes indexing synchronously. All sources must already
 * be in, and a CJK query that needs a file must have prepared it first.
 */
function arriving(
  metas: TemplateMeta[],
  given: SearchSource[],
  multilingual: boolean,
): TemplateSearch & { loaded: Promise<void> } {
  const ids = metas.map((m) => m.id)
  const joined = new Joined(metas.length)
  const styles = new Set<string>()
  const parts: SearchPart[] = []
  // one pass over the scope, not one per category: All has 32 categories and 12,000 templates
  const byCategory = new Map<string | undefined, number[]>()
  const unnamed: number[] = []
  for (const { category } of given) byCategory.set(category, [])
  metas.forEach((m, i) => (byCategory.get(m.category) ?? unnamed).push(i))
  const sources = given.map((source) => ({
    ...source,
    numbers:
      source.category === undefined ? metas.map((_, i) => i) : byCategory.get(source.category)!,
  }))
  if (!byCategory.has(undefined) && unnamed.length)
    sources.push({ numbers: unnamed, resources: {} })
  function setText(part: SearchPart, resources: SearchResources) {
    part.resources = resources
    for (const name of styleWords(
      part.numbers.map((i) => metas[i]!),
      resources,
    ))
      styles.add(name)
  }
  function fallback(part: SearchPart, resources: SearchResources, error: unknown) {
    if (resources.extras || resources.styleWords) return setText(part, resources)
    if (!part.loadText) throw error
    return part
      .loadText()
      .then((text) => setText(part, { ...resources, ...text, staged: undefined }))
  }
  function arrive(part: SearchPart, resources: SearchResources) {
    if (!resources.staged) return setText(part, resources)
    try {
      const words = decodeWords(resources.staged.index)
      const scopeIds = part.numbers.map((i) => ids[i]!)
      const fileIds = resources.staged.fileIds ?? scopeIds
      if (fileIds.length !== scopeIds.length || words.ids !== idsFingerprint(fileIds))
        throw new Error('Template search ids changed')
      let numbers = part.numbers
      if (fileIds !== scopeIds) {
        const scope = new Map(scopeIds.map((id, i) => [id, part.numbers[i]!]))
        numbers = fileIds.map((id) => {
          const n = scope.get(id)
          if (n === undefined) throw new Error('Template search ids changed')
          return n
        })
      }
      checkCount(words, numbers)
      joined.addWords(words, numbers)
      part.fileNumbers = numbers
      part.fileBuild = words.build
      for (const name of words.styles) styles.add(name)
      part.resources = resources
      part.cjkFile = resources.staged.cjk
    } catch (error) {
      return fallback(part, resources, error)
    }
  }
  const arrivals = sources.map(({ numbers, resources, text }) => {
    const part: SearchPart = { numbers, docs: [], loadText: text }
    parts.push(part)
    return resources instanceof Promise
      ? resources.then((r) => arrive(part, r))
      : arrive(part, resources)
  })
  const loaded = Promise.all(arrivals).then(() => undefined)
  void loaded.catch(() => undefined)

  const mini = createIndex(multilingual ? {} : undefined, false)
  const quick = quickIndex(mini, joined, multilingual)
  let forget: (() => void) | undefined
  let cjkIn = false
  const treeCjk: StagedCjk[] = []
  /** a part's CJK words, its own document `i` the scope's `numbers[i]` */
  function joinCjk(part: SearchPart, staged: StagedCjk, numbers: number[]) {
    if (multilingual) joined.addCjk(staged, numbers)
    else {
      const { postings } = staged
      for (let i = 0; i < postings.length; i += 3) postings[i] = numbers[postings[i]!]!
      // the tree takes the words' documents in order
      for (let k = 0; k < staged.keys.length; k++) sortDocuments(staged, k)
      treeCjk.push(staged)
    }
    part.cjkIn = true
    part.docs = []
  }
  /** Text fallback, one document per step. Synchronous callers can finish the same generator. */
  function* stage(part: SearchPart, cjk: boolean): Generator<void, void> {
    const resources = part.resources
    if (!resources) throw new Error('The search data is still loading.')
    const stager = new Stager()
    for (let i = 0; i < part.numbers.length; i++) {
      const m = metas[part.numbers[i]!]!
      const doc = (part.docs[i] ??= toIndexed(m, resources.extras?.[m.id], resources.styleWords))
      if (cjk) stager.cjk(doc, i)
      else stager.add(doc, i)
      yield
    }
    if (cjk) joinCjk(part, stager.packCjk(), part.numbers)
    else joined.addWords(stager.packWords(), part.numbers)
  }
  const wordSteps = (part: SearchPart) => (part.words ??= stage(part, false))
  const cjkSteps = (part: SearchPart) => (part.cjk ??= stage(part, true))
  // Keep only one text stager's postings live across slices.
  let staging = Promise.resolve()
  function pump(steps: Generator<void, void>) {
    const ready = staging.then(() => inSlices(steps))
    staging = ready.catch(() => undefined)
    return ready
  }
  function* fill() {
    yield* quick.fill(ids)
    forget = memoizeTerms(mini)
    quick.lookUp()
  }
  const filling = fill()
  function* finishCjk() {
    yield* joined.joinCjk()
    for (const staged of treeCjk.splice(0)) quick.addCjkTerms(staged)
    forget!()
    cjkIn = true
  }
  const joining = finishCjk()
  async function prepareCjk(part: SearchPart) {
    if (part.cjkIn) return
    if (part.fileNumbers) {
      try {
        if (!part.cjkFile) throw new Error('Missing template CJK index')
        const file = decodeCjk(await part.cjkFile())
        // a CJK file from another build (the site updated since the words arrived)
        // (a file that names no build, of the earlier format, matches nothing)
        if (!file.build || file.build !== part.fileBuild)
          throw new Error('Template search build changed')
        checkCount(file, part.fileNumbers)
        joinCjk(part, file, part.fileNumbers)
        return
      } catch (error) {
        await fallback(part, part.resources!, error)
      }
    }
    await pump(cjkSteps(part))
  }
  let wordsReady: Promise<void> | undefined
  const prepare = async (query: string) => {
    wordsReady ??= Promise.all(
      parts.map(async (part, i) => {
        await arrivals[i]
        if (!part.fileNumbers) await pump(wordSteps(part))
      }),
    ).then(() => inSlices(filling))
    if (!CJK_RE.test(query) || cjkIn) return wordsReady
    await Promise.all([
      wordsReady,
      ...parts.map(async (part, i) => {
        await arrivals[i]
        part.loadingCjk ??= prepareCjk(part).catch((error) => {
          part.loadingCjk = undefined
          throw error
        })
        await part.loadingCjk
      }),
    ])
    await inSlices(joining)
  }
  const index: Indexes = (cjk) => {
    if (!forget) {
      for (const part of parts) {
        if (!part.resources) throw new Error('The search data is still loading.')
        if (!part.fileNumbers) atOnce(wordSteps(part))
      }
      atOnce(filling)
    }
    if (cjk && !cjkIn) {
      for (const part of parts) {
        if (part.cjkIn) continue
        if (part.fileNumbers && !part.resources?.extras)
          throw new Error('Prepare the CJK search data first.')
        atOnce(cjkSteps(part))
      }
      atOnce(joining)
    }
    return mini
  }
  // the query expansion of the search data in so far, in the sources' order, with the lexicons added since
  const extensions: Lexicon[] = []
  const tables = new Set<object>()
  let current: { engine: TemplateSearch; tables: number } | undefined
  const engine = () => {
    for (const { resources } of parts)
      for (const table of [resources?.lexicon, resources?.categoryTerms])
        if (table) tables.add(table)
    if (current?.tables !== tables.size) {
      const merged: SearchResources = { lexicon: {}, categoryTerms: {} }
      const copied = new Set<object>()
      for (const { resources } of parts)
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
 * Same engine, built when a query needs it, with text staged in slices.
 */
export function lazyTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
): TemplateSearch {
  return arriving(metas, [{ resources: resources ?? {} }], !!resources)
}

/** A multilingual search over sources that can still be loading when the query starts. */
export function arrivingTemplateSearch(
  metas: TemplateMeta[],
  sources: SearchSource[],
): TemplateSearch & { loaded: Promise<void> } {
  return arriving(metas, sources, true)
}
