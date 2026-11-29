// SPDX-License-Identifier: Apache-2.0
// Multilingual query expansion over the search lexicon (concept → terms), shared by the
// template search, the style picker and the style site (editors.md, Templates and Style
// picker; styles-site.md, Search). Pure: no search engine, no data.
import { CJK_RE, MAX_CJK_WORD, foldDiacritics, lexiconQueryShards } from './lexicon-shards.mjs'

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
  /** the query's positions, each with its alternatives */
  slots: (query: string) => Slot[]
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

/** unspaced CJK: greedy longest dictionary words, leftovers kept as plain text */
function splitCjk(seg: string, rev: Map<string, string[]>): Slot[] {
  const out: Slot[] = []
  let pending = ''
  for (let i = 0; i < seg.length;) {
    let hit = 0
    for (let n = Math.min(MAX_CJK_WORD, seg.length - i); n >= 2; n--) {
      if (rev.has(seg.slice(i, i + n))) {
        hit = n
        break
      }
    }
    if (!hit) {
      pending += seg[i]
      i++
      continue
    }
    if (pending) out.push(slot(pending, []))
    pending = ''
    const word = seg.slice(i, i + hit)
    out.push(slot(word, rev.get(word)!))
    i += hit
  }
  if (pending) out.push(slot(pending, []))
  return out
}

/**
 * Greedy longest-phrase match over whitespace segments; each slot = the words + their
 * concepts, ORed. `maxWords` covers the longest lexicon term, so a long style name
 * ("Журнальное фото при свете дня") is matched as one phrase.
 */
function expandQuery(q: string, rev: Map<string, string[]>, maxWords: number): Slot[] {
  const segs = foldDiacritics(q.toLowerCase()).split(/\s+/).filter(Boolean)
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
    if (!matched && CJK_RE.test(segs[i]!)) {
      slots.push(...splitCjk(segs[i]!, rev))
      i++
      continue
    }
    const n = matched || 1
    const text = segs.slice(i, i + n).join(' ')
    if (matched || !QUERY_STOPWORDS.has(text)) slots.push(slot(text, concepts))
    i += n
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
    slots: (query) => expandQuery(query, rev, maxWords),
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
  return [...new Set(langs)].flatMap((lang) => {
    const count = counts[lang]
    return count
      ? lexiconQueryShards(query, count).map((n) => ({ lang, n, key: `${lang}.${n}` }))
      : []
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
    await add(query, queryLangs(query, lang))
    const slots = expansion.slots(query)
    const missed = slots.some(
      (slot) => slot.concepts.length === 1 && isLatin(slot.text) && !expansion.has(slot.text),
    )
    if (!missed) return slots
    await add(query, LATIN_LANGS)
    return expansion.slots(query)
  }
}
