// SPDX-License-Identifier: Apache-2.0

export const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u
/** One that makes the letters beside it a longer word: not a Chinese or Japanese one, written without spaces. */
export const JOINED_CHAR = /(?![\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}])[\p{L}\p{M}\p{N}_]/u

/** a character with the marks on it, or a Korean syllable written in its letters */
const CLUSTER =
  /[\u1100-\u1112][\u1161-\u1175]?[\u11a8-\u11c2]?\p{M}*|[\uac00-\ud7a3][\u11a8-\u11c2]?\p{M}*|[^]\p{M}*/gu

/**
 * Text as Find compares it: composed (NFC), so an accent stored as its own character, as
 * macOS file names have it, matches the letter that includes it. `range` gives the place in
 * the text as stored of a match in the composed one, or null where the match begins or ends
 * between a letter and its accent.
 */
export function composedText(text: string): {
  text: string
  range(start: number, end: number): { start: number; end: number } | null
} {
  const composed = text.normalize('NFC')
  const asStored = { text, range: (start: number, end: number) => ({ start, end }) }
  if (composed === text) return asStored
  // for each place in the composed text, the same place as stored; none inside a changed letter
  const places: number[] = []
  let to = 0
  let from = 0
  for (const [stored] of text.matchAll(CLUSTER)) {
    const now = stored.normalize('NFC')
    places[to] = from
    // marks that only changed their order leave the letter before them as it was
    for (let i = 1; i < now.length && now[i - 1] === stored[i - 1]; i++) places[to + i] = from + i
    for (let i = 1; i < now.length && now.at(-i) === stored.at(-i); i++)
      places[to + now.length - i] = from + stored.length - i
    to += now.length
    from += stored.length
  }
  places[to] = from
  // a script that composes by a rule CLUSTER does not know (Kirat Rai)
  if (to !== composed.length) return asStored
  return {
    text: composed,
    range(at, until) {
      const start = places[at]
      const end = places[until]
      return start === undefined || end === undefined ? null : { start, end }
    },
  }
}

/** Where `find` stands in `text`, however the accents of either are stored. */
export function findComposed(text: string, find: string, matchCase = true) {
  const whole = composedText(text)
  const wanted = find.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...whole.text.matchAll(new RegExp(wanted, matchCase ? 'g' : 'gi'))].flatMap(
    (m) => (m[0] && whole.range(m.index, m.index + m[0].length)) || [],
  )
}
