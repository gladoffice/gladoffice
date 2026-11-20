// SPDX-License-Identifier: Apache-2.0
// The command search's matcher (docs/spec/command-search.md, Search quality): exact, prefix,
// word prefix, substring, then a fuzzy subsequence with a gap penalty.

/**
 * Lower case, compatibility forms (full-width Latin), Latin, Greek, Cyrillic and Arabic
 * diacritics dropped, punctuation and the trailing ellipsis as spaces, spaces collapsed.
 * Japanese voiced marks (U+3099, U+309A) stay, so が and か differ.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ҃-҉ً-ٰٟ]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Tier scores: a better tier always beats a worse one, whatever the field or boost. */
const EXACT = 5000
const PREFIX = 4000
const WORD_PREFIX = 3000
const SUBSTRING = 2000
const FUZZY = 1000

/**
 * How well `query` (normalized) matches `text` (normalized): 0 for no match, else a tier
 * score less a small penalty for the length difference (a shorter name is the closer match).
 */
export function matchScore(query: string, text: string): number {
  if (!query || !text) return 0
  const spare = Math.min(99, text.length - query.length)
  if (text === query) return EXACT
  if (text.startsWith(query)) return PREFIX - spare
  if (wordPrefix(query, text)) return WORD_PREFIX - spare
  const at = text.indexOf(query)
  if (at >= 0) return SUBSTRING - Math.min(99, at) - spare / 2
  const gaps = fuzzyGaps(query, text)
  return gaps < 0 ? 0 : Math.max(1, FUZZY - gaps * 20 - spare)
}

/** Every query word is the start of a word of the text, in order ("rot im" ⊂ "rotate image"). */
function wordPrefix(query: string, text: string): boolean {
  const words = text.split(' ')
  let next = 0
  for (const part of query.split(' ')) {
    while (next < words.length && !words[next]!.startsWith(part)) next++
    if (next++ >= words.length) return false
  }
  return true
}

/**
 * The query's letters in order in the text, the first at the start of a word: the number of
 * letters skipped between the first and the last match, or -1 when they are not all there or
 * too far apart (more than one and a half skips per letter). Spaces in the query are ignored.
 */
function fuzzyGaps(query: string, text: string): number {
  const letters = query.replaceAll(' ', '')
  if (letters.length < 2) return -1
  let best = -1
  // try each word start for the first letter; keep the tightest match
  for (
    let start = text.indexOf(letters[0]!);
    start >= 0;
    start = text.indexOf(letters[0]!, start + 1)
  ) {
    if (start > 0 && text[start - 1] !== ' ') continue
    let from = start + 1
    let gaps = 0
    for (const letter of letters.slice(1)) {
      const at = text.indexOf(letter, from)
      if (at < 0) {
        gaps = -1
        break
      }
      gaps += at - from
      from = at + 1
    }
    if (gaps >= 0 && gaps <= letters.length * 1.5 && (best < 0 || gaps < best)) best = gaps
  }
  return best
}

/** The fields a command is matched by, each with its weight. */
export interface MatchFields {
  /** the name in the interface language (weight 3) */
  name: string
  /** the name in English (weight 2) */
  nameEn?: string
  /** the aliases in both languages (weight 1) */
  aliases?: readonly string[]
}

/** A command's best score over its fields, normalized beforehand; 0 for no match. */
export function scoreFields(query: string, fields: MatchFields): number {
  let best = 0
  const take = (text: string | undefined, weight: number) => {
    const score = text ? matchScore(query, text) : 0
    if (score) best = Math.max(best, score + weight)
  }
  take(fields.name, 3)
  take(fields.nameEn, 2)
  for (const alias of fields.aliases ?? []) take(alias, 1)
  return best
}
