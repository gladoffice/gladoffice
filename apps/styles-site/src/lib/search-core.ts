// SPDX-License-Identifier: Apache-2.0
// Style search (docs/spec/styles-site.md, Search): pure, shared by the build and the island.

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

/** The entries that hold every word of the folded query, best first. */
export function matches(entries: readonly Entry[], query: string): Entry[] {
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
  return scored
    .sort((a, b) => a[0] - b[0] || a[1][1].localeCompare(b[1][1]))
    .map(([, entry]) => entry)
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
