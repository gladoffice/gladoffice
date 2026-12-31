// SPDX-License-Identifier: Apache-2.0
// Multilingual query expansion over the search lexicon (concept → terms), shared by the
// template search, the style picker and the style site (editors.md, Templates and Style
// picker; styles-site.md, Search). Pure: no search engine, no data.
import { dictionaryApart, stopWord } from '@gladoffice/i18n/search-rank'
import {
  CJK_RE,
  MAX_CJK_WORD,
  foldDiacritics,
  lexiconBucket,
  lexiconQueryShards,
} from './lexicon-shards.mjs'

/** concept (English) → its terms in one or more languages */
export type Lexicon = Record<string, string[]>

/** one query position */
export interface Slot {
  /** the typed words, folded */
  text: string
  /** the typed text (unless it is a date) and the broadest concepts it stands for: any of them */
  alts: string[]
  /** the typed text and every concept its words stand for */
  concepts: string[]
}

export interface Expansion {
  /** add a lexicon table */
  extend: (lexicon: Lexicon) => void
  /** whether any table has been added */
  readonly empty: boolean
  /** whether a folded word is a term or a concept of the lexicon */
  has: (word: string) => boolean
  /**
   * the query's positions, each with its alternatives; the stop words of `langs` (search-rank's)
   * are never one, even where the lexicon has them as a term (French "de" is no die)
   */
  slots: (query: string, langs?: readonly string[]) => Slot[]
  /** the terms of the tables added so far for these concepts, folded */
  synonyms: (concepts: string[]) => string[]
}

// function words people type in natural queries ("flyer for a bakery"); never required terms
export const QUERY_STOPWORDS = new Set(
  (
    'a an the and or of for to in on with by at from as is are my our your this that ' + // en
    'de la le les des du et un une en au aux pour par sur avec ' + // fr
    'el los las y una del al para por con ' + // es
    'do da dos das e um uma em no na nos nas com ' + // pt
    'der die das und ein eine einen für mit von zu im am ' + // de
    'di il lo gli per della dello ' + // it
    'het een voor met van ' + // nl
    'och för med av ' + // sv
    'i w z na do dla ' + // pl
    'на в и с для по к о ' + // ru/uk
    've ile için bir'
  ) // tr
    .split(/\s+/),
)

const foldTerm = (term: string) => foldDiacritics(term.toLowerCase().trim())

const conceptWords = (concept: string) => concept.split(/[\s-]+/).filter(Boolean)

/**
 * The concepts a term stands for, without those that only narrow another one: a word
 * for porcelain is also a word for blue-and-white porcelain, but every template of the
 * narrower concept already matches the general one, which must not lose its rank.
 */
function broadest(concepts: string[]): string[] {
  return concepts.filter((c) => {
    const words = conceptWords(c)
    return !concepts.some((other) => {
      if (other === c) return false
      const inner = conceptWords(other)
      return inner.length < words.length && inner.every((w) => words.includes(w))
    })
  })
}

/** one query position: the typed text OR any concept it stands for */
function slot(text: string, concepts: string[]): Slot {
  // a date the lexicon knows (e.g. "12-25", or the same day written in Chinese) stands for its occasions only: its
  // digits and CJK characters alone match every dated template (template-semantics.md, Occasions)
  const literal = !(concepts.length && /^\d/.test(text))
  return {
    text,
    alts: [...(literal ? [text] : []), ...broadest(concepts).filter((c) => c !== text)],
    // all of them, also those broadest() leaves out: a word for watercolor names the
    // style "transparent watercolor" too
    concepts: [text, ...concepts],
  }
}

/** the parts of a word written without spaces: CJK letters, or Thai's dictionary words */
function unspacedParts(word: string): string[] {
  if (CJK_RE.test(word)) return [...word]
  const parts = dictionaryApart(word).trim().split(/\s+/)
  return parts.length > 1 ? parts : []
}

/**
 * An unspaced word: greedy longest dictionary words, then stop words dropped, then words of
 * one part (the Japanese for cat in "black cat"); leftovers kept as plain text.
 */
function splitUnspaced(
  parts: readonly string[],
  rev: Map<string, string[]>,
  stop: (text: string) => boolean,
): Slot[] {
  const out: Slot[] = []
  let pending = ''
  /** whether `pending` follows a word of the lexicon */
  let afterWord = false
  const flush = () => {
    // one or two kana after a word are its ending (an adjective's or a verb's), and one other
    // letter there ends a compound (the Chinese for "event" after "product launch"): no words
    // of their own
    if (pending && !(afterWord && /^(?:[぀-ゟ]{1,2}|\p{Script=Han})$/u.test(pending)))
      out.push(slot(pending, []))
    pending = ''
  }
  for (let i = 0; i < parts.length;) {
    const at = (n: number) => parts.slice(i, i + n).join('')
    let hit = 0
    for (let n = Math.min(MAX_CJK_WORD, parts.length - i); n >= 2 && !hit; n--)
      if (rev.has(at(n))) hit = n
    // a stop word of two letters (Japanese "from") before one of one
    const skip = hit ? 0 : ([2, 1].find((n) => i + n <= parts.length && stop(at(n))) ?? 0)
    if (!skip && !hit && rev.has(at(1))) hit = 1
    if (skip || hit) {
      flush()
      if (hit) out.push(slot(at(hit), rev.get(at(hit))!))
      afterWord = !!hit
      i += skip || hit
    } else {
      pending += parts[i]
      i++
    }
  }
  flush()
  return out
}

/** an Arabic word's definite article, alone or after "and", "so", "with", "like" or "for" */
const ARABIC_ARTICLE = /^(?:[وفبك]?ال|لل)(?=..)/u
/** a Russian or Ukrainian word's stem and its case ending (дождя: дожд + я) */
const SLAVIC_ENDING =
  /^(\p{Script=Cyrillic}{3,}?)(?:ами|ями|ого|его|ому|ему|ой|ей|ом|ем|ам|ям|ах|ях|ов|ев|а|я|ы|и|у|ю|е|о|ь)$/u

/**
 * The forms a folded word the lexicon lacks may have there, which lists plain forms: without
 * the Arabic article (المطر: مطر) or with another case ending (дождя: дождь).
 */
function plainForms(word: string): string[] {
  if (ARABIC_ARTICLE.test(word)) return [word.replace(ARABIC_ARTICLE, '')]
  const stem = SLAVIC_ENDING.exec(word)?.[1]
  return stem
    ? ['', 'ь', 'а', 'я', 'о', 'е', 'и'].map((end) => stem + end).filter((form) => form !== word)
    : []
}

/**
 * Greedy longest-phrase match over whitespace segments; each slot = the words + their
 * concepts, ORed. `maxWords` covers the longest lexicon term, so a long style name
 * ("Журнальное фото при свете дня") is matched as one phrase.
 */
function expandQuery(
  q: string,
  rev: Map<string, string[]>,
  maxWords: number,
  langs: readonly string[],
): Slot[] {
  const segs = foldDiacritics(q.toLowerCase()).split(/\s+/).filter(Boolean)
  // a stop word is told as typed: folded, Vietnamese bảng "table" would be bằng "by"
  const typed = q.toLowerCase().split(/\s+/).filter(Boolean)
  const stop = (text: string) => langs.length > 0 && stopWord(text, langs)
  const slots: Slot[] = []
  for (let i = 0; i < segs.length;) {
    let matched = 0
    let concepts: string[] = []
    for (let n = Math.min(maxWords, segs.length - i); n >= 1; n--) {
      const hit = rev.get(segs.slice(i, i + n).join(' '))
      if (hit) {
        matched = n
        concepts = hit
        break
      }
    }
    const seg = segs[i]!
    const parts = matched ? [] : unspacedParts(seg)
    const form = matched ? undefined : plainForms(seg).find((word) => rev.has(word))
    if (matched < 2 && stop(typed.length === segs.length ? typed[i]! : seg)) i++
    else if (parts.length) {
      slots.push(...splitUnspaced(parts, rev, stop))
      i++
    } else if (form) {
      slots.push(slot(seg, rev.get(form)!))
      i++
    } else {
      const n = matched || 1
      const text = segs.slice(i, i + n).join(' ')
      if (matched || !QUERY_STOPWORDS.has(text)) slots.push(slot(text, concepts))
      i += n
    }
  }
  // a query of nothing but function words still searches for them
  return slots.length ? slots : segs.map((w) => slot(w, []))
}

/** The query expansion over the lexicon tables added to it (`extend`). */
export function queryExpansion(lexicon?: Lexicon): Expansion {
  /** folded term → the English concepts it stands for (a concept maps to itself) */
  const rev = new Map<string, string[]>()
  /** concept → its folded terms */
  const terms = new Map<string, Set<string>>()
  /** words in the lexicon's longest term: the phrase window a query is matched with */
  let maxWords = 1
  const add = (term: string, concept: string) => {
    const key = foldTerm(term)
    if (!key) return
    const list = rev.get(key) ?? []
    if (!list.includes(concept)) list.push(concept)
    rev.set(key, list)
    maxWords = Math.max(maxWords, key.split(/\s+/).length)
  }
  const extend = (table: Lexicon) => {
    for (const [concept, list] of Object.entries(table)) {
      add(concept, concept)
      let own = terms.get(concept)
      if (!own) terms.set(concept, (own = new Set()))
      for (const t of list) {
        add(t, concept)
        const key = foldTerm(t)
        if (key) own.add(key)
      }
    }
  }
  if (lexicon) extend(lexicon)
  return {
    extend,
    get empty() {
      return rev.size === 0
    },
    has: (word) => rev.has(word),
    slots: (query, langs = []) => expandQuery(query, rev, maxWords, langs),
    synonyms: (concepts) => [...new Set(concepts.flatMap((c) => [...(terms.get(c) ?? [])]))],
  }
}

// ── the lexicon languages a query needs (editors/design.md, Templates › Search) ──────────
/** writing systems → the lexicon languages written in them */
const SCRIPT_LANGS: [RegExp, string[]][] = [
  [/[぀-ヿ㐀-鿿豈-﫿가-힯ᄀ-ᇿ]/, ['zh', 'zh-TW', 'ja', 'ko']],
  [/[Ѐ-ӿ]/, ['ru', 'uk']],
  [/[؀-ۿ]/, ['ar', 'fa']],
  [/[֐-׿]/, ['he']],
  [/[ऀ-ॿ]/, ['hi']],
  [/[ঀ-৿]/, ['bn']],
  [/[฀-๿]/, ['th']],
  [/[Ͱ-Ͽ]/, ['el']],
]
/** the Latin-script lexicon languages besides English: loaded once a Latin word matches nothing */
export const LATIN_LANGS = [
  'cs',
  'de',
  'es',
  'fr',
  'id',
  'it',
  'ms',
  'nl',
  'pl',
  'pt',
  'sv',
  'tr',
  'vi',
]
const LATIN = /[a-zÀ-ɏ]/i

/** whether a text has a Latin letter */
export const isLatin = (text: string): boolean => LATIN.test(text)

/**
 * The languages whose lexicon a query needs: the UI language's, English's for a Latin query
 * (style and look terms beyond their names, template-semantics.md) and those of the
 * query's writing systems.
 */
export const queryLangs = (query: string, lang: string): string[] => [
  lang,
  ...(isLatin(query) ? ['en'] : []),
  ...SCRIPT_LANGS.flatMap(([script, langs]) => (script.test(query) ? langs : [])),
]

/** a numbered lexicon bucket of a language (`<lang>.<n>`) */
export interface LexiconBucket {
  lang: string
  n: number
  key: string
}

/** The numbered lexicon buckets of `langs` that `query` needs, given each language's count. */
export function lexiconBuckets(
  query: string,
  langs: readonly string[],
  counts: Readonly<Record<string, number>>,
): LexiconBucket[] {
  const words = foldDiacritics(query.toLowerCase()).split(/\s+/)
  // a Thai word's dictionary words, alone and together (CJK letters are in the query shards)
  const spans = words.flatMap((word) => {
    const parts = CJK_RE.test(word) ? [] : unspacedParts(word)
    return parts.flatMap((_, i) =>
      parts.slice(i, i + MAX_CJK_WORD).map((__, n) => parts.slice(i, i + n + 1).join('')),
    )
  })
  return [...new Set(langs)].flatMap((lang) => {
    const count = counts[lang]
    if (!count) return []
    const shards = new Set(lexiconQueryShards(query, count))
    for (const span of spans) shards.add(lexiconBucket(span, count))
    return [...shards].map((n) => ({ lang, n, key: `${lang}.${n}` }))
  })
}

/**
 * A query's positions over the lexicon it needs, as the template search loads it: the
 * buckets of `queryLangs`, then those of every Latin-script language when a Latin word is
 * no term of them. One expansion grows as queries need more buckets, each loaded once with
 * `load` (a failed load is tried again next time). The image library's search, in the app
 * and the CLI (IMAGES.md §12, Searching).
 */
export function lexiconExpander(
  counts: Readonly<Record<string, number>>,
  load: (lang: string, n: number) => Lexicon | Promise<Lexicon>,
): (query: string, lang: string) => Promise<Slot[]> {
  const expansion = queryExpansion()
  const added = new Map<string, Promise<void>>()
  const add = (query: string, langs: readonly string[]) =>
    Promise.all(
      lexiconBuckets(query, langs, counts).map(({ lang, n, key }) => {
        let pending = added.get(key)
        if (!pending) {
          pending = Promise.resolve(load(lang, n)).then((table) => expansion.extend(table))
          pending.catch(() => added.delete(key))
          added.set(key, pending)
        }
        return pending
      }),
    )
  return async (query, lang) => {
    const langs = queryLangs(query, lang)
    await add(query, langs)
    const slots = expansion.slots(query, langs)
    const missed = slots.filter((slot) => slot.concepts.length === 1)
    const latin = missed.some((slot) => isLatin(slot.text) && !expansion.has(slot.text))
    const forms = missed.flatMap((slot) => plainForms(slot.text))
    if (!latin && !forms.length) return slots
    await Promise.all([latin && add(query, LATIN_LANGS), ...forms.map((form) => add(form, langs))])
    return expansion.slots(query, langs)
  }
}
