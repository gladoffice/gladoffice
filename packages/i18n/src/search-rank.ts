// SPDX-License-Identifier: Apache-2.0
// One simple, predictable ranking for every search over named things: command search in
// every editor, the fly-through's places, and the name tiers that put the templates a query
// names first (docs/spec/command-search.md, Ranking; docs/spec/libraries.md, 10, Search order).
// Matching ignores case and diacritics. Tiers, best first:
//   1. exact: the name, then one of the other texts (aliases, the English name), is the query
//   2. prefix: the name starts with the query
//   3. word starts: every query word starts a word of the name, in any order
//   4. all words: every query word appears in the name (before) or in the name and the other
//      texts (aliases, keywords, a menu path)
//   5. partial, only when nothing matched 1–4: some of the query words appear, more first
// Stop words (the, a, of, and… in the interface language and English) are not required words
// in 3–5. Ties: what `first` prefers, then the shorter name, then the given order.

/**
 * Lower case, compatibility forms (full-width Latin), Latin, Greek, Cyrillic and Arabic
 * diacritics dropped, punctuation and the trailing ellipsis as spaces, spaces collapsed.
 * Japanese voiced marks (U+3099, U+309A) stay, so が and か differ.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ҃-҉ً-ٰٟ]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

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
}
const stopWords = new Map(
  Object.entries(STOP).map(([lang, list]) => [lang, new Set(words(normalize(list)))]),
)

/**
 * The words a query requires: its words but the stop words of `lang` and English; all of
 * them when every word is one ("the" alone still searches for "the").
 */
export function queryWords(query: string, lang = 'en'): string[] {
  const all = words(normalize(query))
  const kept = contentWords(all, lang)
  return kept.length ? kept : all
}

/** `all` but the stop words of `lang` and English */
const contentWords = (all: readonly string[], lang: string) =>
  all.filter((word) => !(stopWords.get(lang)?.has(word) || stopWords.get('en')!.has(word)))

/** What a thing is found by, each text normalized beforehand. */
export interface RankFields {
  /** its name in the interface language */
  name: string
  /** its other texts: the English name, aliases, keywords, a menu path */
  others?: readonly string[]
}

/** The tiers (higher is better); a partial match scores below 1, by the share of words. */
export const TIER = {
  EXACT: 6,
  /** an exact alias: still tier 1, after an exact name */
  EXACT_ALIAS: 5.5,
  PREFIX: 5,
  WORD_STARTS: 4,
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
  if (name === query) return TIER.EXACT
  if (others.includes(query)) return TIER.EXACT_ALIAS
  if (name.startsWith(query)) return TIER.PREFIX
  const nameWords = words(name)
  if (wanted.every((word) => nameWords.some((part) => part.startsWith(word))))
    return TIER.WORD_STARTS
  if (wanted.every((word) => name.includes(word))) return TIER.ALL_IN_NAME
  const found = wanted.filter(
    (word) => name.includes(word) || others.some((text) => text.includes(word)),
  ).length
  if (found === wanted.length) return TIER.ALL_WORDS
  return found / (wanted.length + 1)
}

/**
 * `items` that match `query`, best first (docs/spec/command-search.md, Ranking): tiers 1–4,
 * or, when none matched them, the partial matches. Ties: `first` (true first), the shorter
 * name, the given order.
 */
export function rank<T>(
  items: readonly T[],
  query: string,
  fieldsOf: (item: T) => RankFields,
  options: { lang?: string; first?: (item: T) => boolean } = {},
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

/** a character of a script written without spaces */
const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u

/**
 * Letters, digits and spaces that `normalize` keeps as they are but for case: ASCII ones,
 * Hiragana and Katakana letters, the unified Han ideographs and the Hangul syllables (no
 * compatibility forms, voiced marks or punctuation)
 */
const PLAIN = /^[a-z0-9 ぁ-ゖゝ-ゟァ-ヺー-ヿ㐀-䶿一-鿿가-힣]*$/i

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

/** The items' names, indexed by their whole words, for `namesFirst`. */
export interface NamesIndex<K> {
  /** the name tier of each item the query names (TIER.EXACT, PREFIX or ALL_IN_NAME) */
  tiers(query: string, lang?: string): Map<K, number>
}

/**
 * The names index of a library (each item its names: those in the interface language and in
 * English), built once and asked for every query. A query names an item when one of its names
 * is the query (case, diacritics and punctuation aside: TIER.EXACT), starts with the query and
 * a word boundary (TIER.PREFIX), or holds every word of the query but the stop words as a
 * whole word (TIER.ALL_IN_NAME). A name in a script without spaces holds a word anywhere,
 * for a query of two characters or more. A query of one character, or of stop words alone,
 * names nothing. The cost of a query is that of the names holding its first word.
 */
export function namesIndex<K>(entries: Iterable<readonly [K, readonly string[]]>): NamesIndex<K> {
  const keys: K[] = []
  /** each item's names, normalized */
  const texts: string[][] = []
  /** whole word → the numbers of the items with a name holding it */
  const byWord = new Map<string, number[]>()
  /** a character of a name with a script without spaces → the numbers of those items */
  const byChar = new Map<string, number[]>()
  const add = (map: Map<string, number[]>, part: string, at: number) => {
    const list = map.get(part)
    if (!list) map.set(part, [at])
    else if (list[list.length - 1] !== at) list.push(at)
  }
  const raw: string[] = []
  const owner: number[] = []
  for (const [key, names] of entries) {
    for (const name of names) {
      if (!name) continue
      raw.push(name)
      owner.push(keys.length)
    }
    keys.push(key)
    texts.push([])
  }
  normalizeNames(raw).forEach((text, i) => {
    const at = owner[i]!
    const own = texts[at]!
    if (!text || own.includes(text)) return
    own.push(text)
    for (const word of text.split(' ')) add(byWord, word, at)
    if (NO_SPACES.test(text)) for (const char of text) if (char !== ' ') add(byChar, char, at)
  })
  return {
    tiers(query, lang = 'en') {
      const out = new Map<K, number>()
      const q = normalize(query)
      if ([...q].length < 2) return out
      const wanted = contentWords(words(q), lang)
      if (!wanted.length) return out
      const unspacedQuery = NO_SPACES.test(q)
      // the items with a name holding the first word: whole, or in a name without spaces
      const first = wanted[0]!
      const candidates = new Set(byWord.get(first))
      if (NO_SPACES.test(first))
        for (const at of byChar.get([...first][0]!) ?? []) candidates.add(at)
      for (const at of candidates) {
        let best = 0
        for (const text of texts[at]!) {
          const own = text.split(' ')
          const unspaced = NO_SPACES.test(text)
          const holds = (word: string) =>
            own.includes(word) || (unspaced && NO_SPACES.test(word) && text.includes(word))
          const tier =
            text === q
              ? TIER.EXACT
              : text.startsWith(`${q} `) || (unspacedQuery && unspaced && text.startsWith(q))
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
