// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * The template search index's words, without the search engine: how a template's text
 * is split into words (`tokenize`, `indexTokens`), and its words counted into plain lists
 * (`Stager`) that `quickIndex` (templateSearch.ts) puts into the index. The staging runs on
 * the main thread or in Web Workers (`stage.worker.ts`), a part of the catalogue each.
 */
import type { TemplateMeta } from '../types'
import { CJK_RE, foldDiacritics } from './lexicon-shards.mjs'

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
export const CJK_CODE_LENGTH = 4
export const CJK_CODED_RE = /^[\x80-\x9f]/

export function codeCjk(token: string): string {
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

export interface SearchExtra {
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

export interface IndexedTemplate {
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

/** the index's fields, in the order of their numbers in the index */
export const FIELDS = [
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
] as const

export function toIndexed(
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

const CJK_RUN_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/g

/**
 * A word's occurrences until it is first looked up: (document, field, count) triples in
 * the order MiniSearch would add them (`quickIndex`), in one piece or in a piece per part
 * of the catalogue that has the word.
 */
export type Postings = Int32Array | Int32Array[]

/**
 * Staged words, packed for a message: each key's postings are
 * `postings[offsets[i]..offsets[i + 1]]`, keys in the order they first occurred.
 */
export interface Packed<K> {
  keys: K[]
  postings: Int32Array<ArrayBuffer>
  offsets: Int32Array<ArrayBuffer>
}

/** The words without CJK of some documents, and each document's field lengths. */
export interface StagedWords extends Packed<string> {
  /** different words of each document's fields, `FIELDS.length` per document */
  lengths: Int32Array<ArrayBuffer>
}

/** The CJK words of some documents by their numbers (`cjkPairKey`). */
export type StagedCjk = Packed<number>

function pack<K>(lists: Map<K, number[]>): Packed<K> {
  let total = 0
  for (const list of lists.values()) total += list.length
  const postings = new Int32Array(total)
  const offsets = new Int32Array(lists.size + 1)
  const keys: K[] = []
  let at = 0
  for (const [key, list] of lists) {
    postings.set(list, at)
    at += list.length
    offsets[keys.push(key)] = at
  }
  return { keys, postings, offsets }
}

/** a word's list gains one occurrence; a word met again in the same field adds to its last entry */
function occur(lists: Map<unknown, number[]>, key: unknown, doc: number, field: number): boolean {
  let list = lists.get(key)
  if (!list) lists.set(key, (list = []))
  const n = list.length
  if (n && list[n - 3] === doc && list[n - 2] === field) {
    list[n - 1]++
    return false
  }
  list.push(doc, field, 1)
  return true
}

/**
 * Counts documents' words, by document number, into plain lists: each word's
 * occurrences (`Postings`) in the order MiniSearch would add them, and each field's
 * different words (CJK ones included, counted without making a string of each). The CJK
 * words are a pass of their own (`cjk`), made only when a query needs them.
 */
export class Stager {
  private readonly words = new Map<string, number[]>()
  private readonly lengths: number[] = []
  private readonly cjkWords = new Map<number, number[]>()

  /** the words without CJK of document `doc` */
  add(text: IndexedTemplate, doc: number) {
    for (let field = 0; field < FIELDS.length; field++) {
      const { words, cjk } = wordsBesideCjk(text[FIELDS[field]])
      let different = cjk
      for (const word of words) if (occur(this.words, word, doc, field)) different++
      this.lengths.push(different)
    }
  }

  /** the CJK words of document `doc`, in the order `cjkTokens` gives them */
  cjk(text: IndexedTemplate, doc: number) {
    for (let field = 0; field < FIELDS.length; field++)
      for (const [run] of text[FIELDS[field]].matchAll(CJK_RUN_RE))
        for (let i = 0; i < run.length; i++) {
          occur(this.cjkWords, run.charCodeAt(i), doc, field)
          if (i + 1 < run.length) occur(this.cjkWords, cjkPairKey(run, i), doc, field)
        }
  }

  packWords(): StagedWords {
    return { ...pack(this.words), lengths: Int32Array.from(this.lengths) }
  }

  packCjk(): StagedCjk {
    return pack(this.cjkWords)
  }
}

/** What a staging worker gets: a part of the catalogue, its documents numbered from `start`. */
export interface StageRequest {
  metas: TemplateMeta[]
  extras: Record<string, SearchExtra>
  styleWords: Record<string, string>
  start: number
}

/** A staging worker's two answers: the words without CJK first, then the CJK words. */
export type StageReply = { words: StagedWords } | { cjk: StagedCjk }

/** Stages a request's documents, its words without CJK, then its CJK words (`stage.worker.ts`). */
export function stageRequest(
  { metas, extras, styleWords, start }: StageRequest,
  reply: (answer: StageReply, transfer: ArrayBuffer[]) => void,
) {
  const docs = metas.map((meta) => toIndexed(meta, extras[meta.id], styleWords))
  const stager = new Stager()
  docs.forEach((doc, i) => stager.add(doc, start + i))
  const words = stager.packWords()
  reply({ words }, [words.postings.buffer, words.offsets.buffer, words.lengths.buffer])
  docs.forEach((doc, i) => stager.cjk(doc, start + i))
  const cjk = stager.packCjk()
  reply({ cjk }, [cjk.postings.buffer, cjk.offsets.buffer])
}
