// SPDX-License-Identifier: Apache-2.0
// Style search (docs/spec/styles-site.md, Search): pure, shared by the build and the island.
// TODO(arch): use @gladoffice/artboard exports after the Tailwind merge (check-imports)
import type { Expansion } from '../../../../packages/artboard/src/search/expand'
// the islands build the expansion over `synonyms-<lang>.json`
export { queryExpansion } from '../../../../packages/artboard/src/search/expand'
import { CJK_RE } from '../../../../packages/artboard/src/search/lexicon-shards.mjs'

/** [style id, name in the page's language, folded names and terms, a second name to show] */
export type Entry = [string, string, string, string]

/** lower case, accents and width folded, punctuation as spaces */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim()
}

/** a synonym shorter than this (two CJK characters, three letters) matches too much as a substring */
const longEnough = (word: string) => word.length >= (CJK_RE.test(word) ? 2 : 3)

/**
 * The entries that hold every word of the folded query, best first; then, with `synonyms`
 * (the lexicon of `synonyms-<lang>.json`), those where each query word or phrase is one of
 * the words of a concept it stands for.
 */
export function matches(entries: readonly Entry[], query: string, synonyms?: Expansion): Entry[] {
  const words = query.split(' ').filter(Boolean)
  if (!words.length) return []
  const scored: [number, Entry][] = []
  for (const entry of entries) {
    const hay = entry[2]
    if (!words.every((w) => hay.includes(w))) continue
    const name = fold(entry[1])
    const score = name === query ? 0 : name.startsWith(query) ? 1 : name.includes(query) ? 2 : 3
    scored.push([score, entry])
  }
  const exact = scored
    .sort((a, b) => a[0] - b[0] || a[1][1].localeCompare(b[1][1]))
    .map(([, entry]) => entry)
  if (!synonyms || synonyms.empty) return exact
  const slots = synonyms.slots(query)
  if (!slots.some((slot) => slot.concepts.length > 1)) return exact
  const alternatives = slots.map((slot) => [
    ...new Set([
      ...slot.alts.map(fold),
      ...synonyms.synonyms(slot.concepts).map(fold).filter(longEnough),
    ]),
  ])
  const found = new Set(exact)
  return [
    ...exact,
    ...entries
      .filter(
        (entry) =>
          !found.has(entry) &&
          alternatives.every((list) => list.some((w) => w && entry[2].includes(w))),
      )
      .sort((a, b) => a[1].localeCompare(b[1])),
  ]
}

/**
 * One style's entry: its name and other words in the page's language and in English; beside
 * the name it shows `alias` (the first alias), else the English name when that differs.
 */
export function entryOf(
  id: string,
  name: string,
  terms: readonly string[],
  english: readonly string[],
  alias: string | undefined = terms[0],
): Entry {
  const second = alias ?? (english[0] !== name ? english[0] : '') ?? ''
  return [
    id,
    name,
    fold([name, ...terms, ...english, id.replace(/-/g, ' ')].join(' | ')),
    second ?? '',
  ]
}
