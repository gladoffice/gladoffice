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

export function tokenize(text: string): string[] {
  const tokens: string[] = []
  // split into CJK runs and non-CJK runs
  for (const part of text.split(/([぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+)/)) {
    if (!part) continue
    if (CJK_RE.test(part)) {
      tokens.push(...cjkTokens(part))
      continue
    }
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
  return tokens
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
 * lengths (MiniSearch counts the tokens before `processTerm`): every other word scores
 * as in the full index, and a word without CJK can never match a coded CJK one.
 */
function createIndex(resources?: SearchResources, cjk = true) {
  return new MiniSearch<IndexedTemplate>({
    fields: FIELDS,
    storeFields: ['id'],
    tokenize: indexTokens,
    processTerm: cjk ? lowerCase : (term) => (CJK_CODED_RE.test(term) ? null : lowerCase(term)),
    searchOptions: {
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
  _options: { searchOptions: Record<string, unknown> }
  _index: TermTree
  executeQuerySpec: (query: TermQuery, options: Record<string, unknown>) => TermHits
}
/** MiniSearch's radix tree of the indexed words (internal) */
interface TermTree {
  /** the root node: edge → child node */
  _tree: Map<string, unknown>
  /** the words within `maxDistance` edits of `term` */
  fuzzyGet: (term: string, maxDistance: number) => Map<string, unknown>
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
function memoizeTerms(mini: MiniSearch<IndexedTemplate>): MiniSearch<IndexedTemplate> {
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
  return mini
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

/**
 * Same engine, indexed when a query needs it: `prepare` indexes in small chunks that
 * yield to the event loop, since building the full multilingual index takes a second or
 * more, which would freeze typing on the main thread. A query without CJK gets an index
 * without the CJK words (half of the catalogue's), and once a query has CJK, the full
 * index answers every query. `search` without `prepare` indexes synchronously.
 */
export function lazyTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
): TemplateSearch {
  const docs = metas.map((m) => toIndexed(m, resources?.extras?.[m.id], resources?.styleWords))
  let full: MiniSearch<IndexedTemplate> | undefined
  let partial: MiniSearch<IndexedTemplate> | undefined
  const building = new Map<boolean, Promise<void>>()
  const built = (cjk: boolean, mini: MiniSearch<IndexedTemplate>) => {
    if (cjk) {
      partial = undefined
      return (full ??= mini)
    }
    return full ?? (partial ??= mini)
  }
  const wanted = (cjk: boolean) => cjk || !!full
  const index: Indexes = (cjk) => {
    const withCjk = wanted(cjk)
    const ready = withCjk ? full : partial
    if (ready) return ready
    const mini = createIndex(resources, withCjk)
    mini.addAll(docs)
    return built(withCjk, memoizeTerms(mini))
  }
  const prepare = async (query: string) => {
    const withCjk = wanted(CJK_RE.test(query))
    if (withCjk ? full : partial) return
    let pending = building.get(withCjk)
    if (!pending) {
      const mini = createIndex(resources, withCjk)
      pending = mini
        .addAllAsync(docs, { chunkSize: 200 })
        .then(() => void built(withCjk, memoizeTerms(mini)))
      building.set(withCjk, pending)
    }
    await pending
  }
  return searcher(index, resources, prepare, styleWords(metas, resources))
}
