// SPDX-License-Identifier: Apache-2.0
// One simple, predictable ranking for every search over named things: command search in
// every editor, the fly-through's places, and the name tiers that put the templates a query
// names first (docs/spec/command-search.md, Ranking; docs/spec/libraries.md, 10, Search order).
// Matching ignores case and diacritics. Tiers, best first:
//   1. exact: the name, then one of the other texts (aliases, the English name), is the query
//   2. prefix: the name starts with the query
//   3. word starts: every query word starts a word of the name, in any order; then the same
//      (or a prefix) on the English name, for an English query in another interface language
//   4. all words: every query word appears in the name (before) or in the name and the other
//      texts (aliases, keywords) and its context (a menu path)
//   5. partial, only when nothing matched 1–4: some of the query words appear, more first
// Stop words (the, a, of, and… in the interface language and English) are not required words
// in 3–5. Ties: what `first` prefers, then the shorter name, then the given order.

/**
 * Lower case, compatibility forms (full-width Latin), Latin, Greek, Cyrillic, Arabic and Hebrew
 * diacritics dropped, punctuation and the trailing ellipsis as spaces, spaces collapsed.
 * Japanese voiced marks (U+3099, U+309A) stay, so が and か differ.
 */
export function normalize(text: string): string {
  // đ has no decomposition: "duong" finds "đường" only this way
  return spaced(
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ҃-҉\u05b0-\u05bd\u05bf\u05c1\u05c2\u05c7ً-ٰٟ]/g, '')
      .normalize('NFC'),
  )
    .replace(/đ/g, 'd')
    .replace(/ł/g, 'l')
}

const spaced = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** `normalize` with the diacritics kept: the same words, one for one */
const written = (text: string) => spaced(text.normalize('NFKC'))

/** the words of a normalized text (a text without spaces, Chinese or Japanese, is one word) */
export const words = (text: string): string[] => (text ? text.split(' ') : [])

/** words no search needs, per language (normalized as queries are) */
const STOP: Record<string, string> = {
  // not "as": it names commands (Save as, Export as)
  en: 'the a an of and or to in on for with by at from',
  fr: 'le la les l un une des de du d et ou a au aux en pour par sur avec',
  de: 'der die das den dem des ein eine einen einem einer und oder zu im in von mit fur auf am',
  es: 'el la los las un una unos unas de del y o a al en con por para',
  it: 'il lo la i gli le un uno una di del della e o a al in con per da su',
  pt: 'o a os as um uma de do da dos das e ou em no na com por para',
  nl: 'de het een van en of in op met voor te naar',
  pl: 'i w z na do o a lub oraz dla od',
  cs: 'a i v ve z ze na do o s se k pro nebo od',
  ru: 'и в во на с со к о об от для или по из',
  id: 'dan atau di ke dari untuk yang dengan pada',
  ms: 'dan atau di ke dari untuk yang dengan pada',
  zh: '的 地 与 和 及 在 于 或 之 从 向 对',
  'zh-TW': '的 地 與 和 及 在 於 或 之 從 向 對',
  ja: 'の と は が を に で も や へ から まで より',
  ko: '은 는 이 가 을 를 의 에 에서 와 과 하고 도 으로 로',
  th: 'ของ และ กับ หรือ ใน ที่ เพื่อ จาก โดย แก่',
  ar: 'في من إلى على عن مع بين أو ثم حتى و أم',
  hi: 'का के की को से में पर और या तक व तथा',
  vi: 'của và ở trong với cho bằng hoặc các những',
  he: 'של על עם אל מן את או בין וגם ו',
}
/** each language's stop words as written and with their diacritics dropped */
const stopWords = new Map(
  Object.entries(STOP).map(([lang, list]) => [
    lang,
    { written: new Set(words(written(list))), folded: new Set(words(normalize(list))) },
  ]),
)

/**
 * Whether a word is a stop word of one of `langs`: as written, or, typed without diacritics,
 * as folded. A word typed with diacritics is matched as written, since folding turns content
 * words into stop words (Vietnamese bảng "table" into bằng, ô "cell" into ở).
 */
function isStop(asWritten: string, folded: string, langs: readonly string[]) {
  return langs.some((lang) => {
    const stop = stopWords.get(lang)
    return (
      !!stop && (stop.written.has(asWritten) || (asWritten === folded && stop.folded.has(folded)))
    )
  })
}

/** Whether `word` (one word, as typed) is a stop word of one of `langs`. */
export const stopWord = (word: string, langs: readonly string[]): boolean =>
  isStop(written(word), normalize(word), langs)

/**
 * The words a query requires: its words but the stop words of `lang` and English; all of
 * them when every word is one ("the" alone still searches for "the").
 */
export function queryWords(query: string, lang = 'en'): string[] {
  const all = words(normalize(query))
  const kept = contentWords(all, words(written(query)), lang)
  return kept.length ? kept : all
}

/** `all` but the stop words of `lang` and English, checked against the words `asWritten` */
const contentWords = (all: readonly string[], asWritten: readonly string[], lang: string) => {
  // a word of nothing but diacritics leaves the two lists out of step
  const typed = asWritten.length === all.length ? asWritten : all
  return all.filter((word, at) => !isStop(typed[at]!, word, [lang, 'en']))
}

/** What a thing is found by, each text normalized beforehand. */
export interface RankFields {
  /** its name in the interface language */
  name: string
  /** its other names: the English name, aliases */
  others?: readonly string[]
  /** its English name when the interface is in another language (also one of `others`) */
  en?: string
  /** where it is, such as a menu path: holds query words, but is never an exact match */
  context?: string
}

/** The tiers (higher is better); a partial match scores below 1, by the share of words. */
export const TIER = {
  EXACT: 6,
  /** an exact alias: still tier 1, after an exact name */
  EXACT_ALIAS: 5.5,
  PREFIX: 5,
  WORD_STARTS: 4,
  /** the English name starts with the query or its words: still tier 3, after the name */
  EN_WORD_STARTS: 3.5,
  ALL_IN_NAME: 3,
  ALL_WORDS: 2,
} as const

/**
 * How `fields` match a query (normalized, and its required `wanted` words): a TIER, a partial
 * share below 1, or 0 for no match.
 */
export function rankScore(query: string, wanted: readonly string[], fields: RankFields): number {
  if (!query) return 0
  const { name } = fields
  const others = fields.others ?? []
  const context = fields.context ?? ''
  if (name === query) return TIER.EXACT
  if (others.includes(query)) return TIER.EXACT_ALIAS
  if (name.startsWith(query)) return TIER.PREFIX
  const startsWords = (text: string) => {
    const parts = words(text)
    return wanted.every((word) => parts.some((part) => part.startsWith(word)))
  }
  if (startsWords(name)) return TIER.WORD_STARTS
  const en = fields.en
  if (en && (en.startsWith(query) || startsWords(en))) return TIER.EN_WORD_STARTS
  if (wanted.every((word) => name.includes(word))) return TIER.ALL_IN_NAME
  const found = wanted.filter(
    (word) =>
      name.includes(word) || others.some((text) => text.includes(word)) || context.includes(word),
  ).length
  if (found === wanted.length) return TIER.ALL_WORDS
  return found / (wanted.length + 1)
}

/**
 * `items` that match `query`, best first (docs/spec/command-search.md, Ranking): tiers 1–4,
 * or, when none matched them, the partial matches. Ties: `first` (true, or the higher number, first), the shorter
 * name, the given order.
 */
export function rank<T>(
  items: readonly T[],
  query: string,
  fieldsOf: (item: T) => RankFields,
  options: { lang?: string; first?: (item: T) => boolean | number } = {},
): T[] {
  const q = normalize(query)
  const wanted = queryWords(query, options.lang)
  const scored = items
    .map((item, order) => {
      const fields = fieldsOf(item)
      return { item, order, length: fields.name.length, score: rankScore(q, wanted, fields) }
    })
    .filter(({ score }) => score > 0)
  const whole = scored.some(({ score }) => score >= 1)
  const first = options.first
  return scored
    .filter(({ score }) => !whole || score >= 1)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (first ? Number(first(b.item)) - Number(first(a.item)) : 0) ||
        a.length - b.length ||
        a.order - b.order,
    )
    .map(({ item }) => item)
}

// ── Names first (docs/spec/libraries.md, 10, Search order) ──────────────────────────────

/** Chinese, Japanese and Korean letters (and the long-vowel mark): no word boundaries */
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}ー'
const UNSPACED = new RegExp(`[${CJK}]`, 'u')
/** a CJK letter next to a Latin, Greek or Cyrillic letter or a digit, either way round */
const MEET = new RegExp(
  `([${CJK}])(?=[\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Nd}])|([\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Nd}])(?=[${CJK}])`,
  'gu',
)

/** Thai, Lao, Myanmar and Khmer letters, written without spaces between words */
const DICTIONARY = '\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Myanmar}\\p{Script=Khmer}'
const DICTIONARY_LETTER = new RegExp(`[${DICTIONARY}]`, 'u')
const DICTIONARY_RUN = new RegExp(`[${DICTIONARY}]+`, 'gu')
/** the platform's word dictionaries for these scripts (none: a run stays one word) */
const dictionaryWords =
  typeof Intl === 'object' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('th', { granularity: 'word' })
    : null

/**
 * a name or query as written, with a space between the dictionary words of a Thai, Lao,
 * Myanmar or Khmer run: found before normalizing, which decomposes some of their vowels
 * (the dictionary would no longer know the words)
 */
export function dictionaryApart(text: string): string {
  if (!dictionaryWords || !DICTIONARY_LETTER.test(text)) return text
  return text.replace(
    DICTIONARY_RUN,
    (run) => ` ${Array.from(dictionaryWords.segment(run), ({ segment }) => segment).join(' ')} `,
  )
}

/** a normalized text with a word boundary wherever CJK meets another script */
const apart = (text: string) => (UNSPACED.test(text) ? text.replace(MEET, '$1$2 ') : text)

/** a CJK word long enough to count inside a longer run */
const insideWord = (word: string) => UNSPACED.test(word) && [...word].length >= 2

/**
 * Letters, digits and spaces that `normalize` keeps as they are but for case: ASCII ones,
 * Hiragana and Katakana letters, the unified Han ideographs and the Hangul syllables (no
 * compatibility forms, voiced marks, punctuation or the digraphs ゟ and ヿ)
 */
const PLAIN = /^[a-z0-9 ぁ-ゖゝゞァ-ヺー-ヾ㐀-䶿一-鿿가-힣]*$/i

/** a private-use character: `normalize` keeps it, and nothing composes across it */
const APART = ''

/**
 * `names.map(normalize)`, at a fraction of the cost: a name that needs no Unicode pass is
 * only lower-cased and spaced, and the others are normalized together, in one call.
 */
function normalizeNames(names: readonly string[]): string[] {
  const out = new Array<string>(names.length)
  const rest: number[] = []
  names.forEach((name, at) => {
    if (name.includes(APART)) out[at] = normalize(name)
    else if (PLAIN.test(name)) out[at] = name.toLowerCase().replace(/ +/g, ' ').trim()
    else if (!/[^ -~]/.test(name))
      out[at] = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
    else rest.push(at)
  })
  if (rest.length) {
    const together = normalize(rest.map((at) => names[at]).join(APART)).split(APART)
    rest.forEach((at, i) => (out[at] = together[i]!.trim()))
  }
  return out
}

/** the normalized query and its wanted words, or undefined when it can name nothing */
function namesQueryOf(query: string, lang: string) {
  const split = dictionaryApart(query)
  const q = apart(normalize(split))
  if ([...q].length < 2) return undefined
  const wanted = contentWords(words(q), words(apart(written(split))), lang)
  return wanted.length ? { q, wanted } : undefined
}

/**
 * Whether `query` can name an item: not a query of one character or of stop words alone
 * (those keep the library's order, and need no names index).
 */
export const namesQuery = (query: string, lang = 'en'): boolean => !!namesQueryOf(query, lang)

/** The items' names, indexed by their whole words, for `namesFirst`. */
export interface NamesIndex<K> {
  /** the name tier of each item the query names (TIER.EXACT, PREFIX or ALL_IN_NAME) */
  tiers(query: string, lang?: string): Map<K, number>
}

/** whether `text` starts with `q` at a word boundary (in a CJK run, at any character) */
function startsWord(text: string, q: string) {
  if (text.length <= q.length || !text.startsWith(q)) return false
  if (text[q.length] === ' ') return true
  return (
    UNSPACED.test([...q].pop()!) && UNSPACED.test(String.fromCodePoint(text.codePointAt(q.length)!))
  )
}

/**
 * The names index of a library (each item its names: its name, its English name and its name
 * in the interface language), built once and asked for every query. A query names an item
 * when one of its names is the query (case, diacritics and punctuation aside: TIER.EXACT),
 * starts with the query at a word boundary (TIER.PREFIX), or holds every word of the query
 * but the stop words as a whole word (TIER.ALL_IN_NAME). Where CJK meets a Latin, Greek or
 * Cyrillic letter or a digit there is a word boundary; in a CJK run a query word of two
 * characters or more counts anywhere. A query of one character, or of stop words alone,
 * names nothing. The cost of a query is that of the names holding its first word.
 *
 * Built in slices: each step indexes `slice` names, and the last returns the index
 * (`namesIndex` runs them all at once).
 */
export function* buildNamesIndex<K>(
  entries: Iterable<readonly [K, readonly string[]]>,
  slice = 500,
): Generator<void, NamesIndex<K>, void> {
  const keys: K[] = []
  /** each item's names, normalized */
  const texts: string[][] = []
  /** whole word → the numbers of the items with a name holding it */
  const byWord = new Map<string, number[]>()
  /** a character of a CJK name → the numbers of those items */
  const byChar = new Map<string, number[]>()
  const add = (map: Map<string, number[]>, part: string, at: number) => {
    const list = map.get(part)
    if (!list) map.set(part, [at])
    else if (list[list.length - 1] !== at) list.push(at)
  }
  // a slice's names, read from `entries` only as the slice is indexed
  let raw: string[] = []
  let owner: number[] = []
  const indexSlice = () => {
    normalizeNames(raw).forEach((normalized, i) => {
      const text = apart(normalized)
      const at = owner[i]!
      const own = texts[at]!
      if (!text || own.includes(text)) return
      own.push(text)
      for (const word of text.split(' ')) add(byWord, word, at)
      if (UNSPACED.test(text)) for (const char of text) if (char !== ' ') add(byChar, char, at)
    })
    raw = []
    owner = []
  }
  for (const [key, names] of entries) {
    for (const name of names) {
      if (!name) continue
      raw.push(dictionaryApart(name))
      owner.push(keys.length)
    }
    keys.push(key)
    texts.push([])
    if (raw.length >= slice) {
      indexSlice()
      yield
    }
  }
  indexSlice()
  return {
    tiers(query, lang = 'en') {
      const out = new Map<K, number>()
      const asked = namesQueryOf(query, lang)
      if (!asked) return out
      const { q, wanted } = asked
      // the items with a name holding the first word: whole, or inside a CJK run
      const first = wanted[0]!
      const candidates = new Set(byWord.get(first))
      // a CJK word, even of one character, may end a prefix of a name (after a stop word)
      if (UNSPACED.test(first))
        for (const at of byChar.get([...first][0]!) ?? []) candidates.add(at)
      for (const at of candidates) {
        let best = 0
        for (const text of texts[at]!) {
          const own = text.split(' ')
          const holds = (word: string) =>
            own.includes(word) || (insideWord(word) && text.includes(word))
          const tier =
            text === q
              ? TIER.EXACT
              : startsWord(text, q)
                ? TIER.PREFIX
                : wanted.every(holds)
                  ? TIER.ALL_IN_NAME
                  : 0
          if (tier > best) best = tier
        }
        if (best) out.set(keys[at]!, best)
      }
      return out
    },
  }
}

/** `buildNamesIndex` at once */
export function namesIndex<K>(entries: Iterable<readonly [K, readonly string[]]>): NamesIndex<K> {
  const steps = buildNamesIndex(entries)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}

/**
 * `items` (a library search's results, in its order) with those the query names first
 * (`namesIndex`): by tier, each group in the given order; nothing is added or dropped.
 */
export function namesFirst<K>(
  items: readonly K[],
  query: string,
  index: NamesIndex<K>,
  lang = 'en',
): K[] {
  const tiers = index.tiers(query, lang)
  if (!tiers.size || items.length < 2) return [...items]
  const groups = new Map<number, K[]>()
  const rest: K[] = []
  for (const item of items) {
    const tier = tiers.get(item)
    if (!tier) rest.push(item)
    else {
      const group = groups.get(tier)
      if (group) group.push(item)
      else groups.set(tier, [item])
    }
  }
  return [...[...groups.keys()].sort((a, b) => b - a).flatMap((tier) => groups.get(tier)!), ...rest]
}
