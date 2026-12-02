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
  const stop = (word: string) => stopWords.get(lang)?.has(word) || stopWords.get('en')!.has(word)
  const kept = all.filter((word) => !stop(word))
  return kept.length ? kept : all
}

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
