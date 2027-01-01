// SPDX-License-Identifier: Apache-2.0
import { lcs } from '@gladoffice/platform/lcs'
import { LINE_BREAK } from './lines'

/** A piece of a line; what is `changed` is not in the other text. */
export interface TextPart {
  text: string
  changed: boolean
}
export interface ComparedLine {
  /** counted from 1 */
  number: number
  parts: TextPart[]
}
/** `same` and `changed` have both lines, `removed` only the one before, `added` the one after. */
export interface ComparedRow {
  kind: 'same' | 'changed' | 'removed' | 'added'
  before?: ComparedLine
  after?: ComparedLine
}

/** Past so many differences the search takes too much memory: what it has not met is changed. */
const MAX_LINE_EDITS = 2000
const MAX_WORD_EDITS = 1000
/** Lines with less of their letters in common are one removed and one added, not one changed. */
const ALIKE = 1 / 3

interface Words {
  all: string[]
  /** the letters and digits in them, of which the spaces and signs are none */
  letters: number
}

const linesOf = (text: string) =>
  text === '' ? [] : text.replace(/(?:\r\n|\r|\n)$/, '').split(LINE_BREAK)
const weight = (word: string) => (/[\p{L}\p{N}]/u.test(word) ? word.length : 0)
const line = (text: string, at: number, changed = false): ComparedLine => ({
  number: at + 1,
  parts: [{ text, changed }],
})

/** Two texts line by line, in order. The kind of line break, and one at the end, do not count. */
export function compareTexts(before: string, after: string): ComparedRow[] {
  const a = linesOf(before)
  const b = linesOf(after)
  const segmenter = new Intl.Segmenter('en', { granularity: 'word' })
  const wordsOf = (text: string): Words => {
    const all = Array.from(segmenter.segment(text), ({ segment }) => segment)
    return { all, letters: all.reduce((sum, word) => sum + weight(word), 0) }
  }
  const rows: ComparedRow[] = []
  let [i, k] = [0, 0]
  const unpaired = (toA: number, toB: number) => {
    for (; i < toA; i++) rows.push({ kind: 'removed', before: line(a[i]!, i, true) })
    for (; k < toB; k++) rows.push({ kind: 'added', after: line(b[k]!, k, true) })
  }
  for (const [nextA, nextB] of [...lcs(a, b, MAX_LINE_EDITS), [a.length, b.length] as const]) {
    if (i < nextA && k < nextB) {
      const own = a.slice(i, nextA).map(wordsOf)
      const other = b.slice(k, nextB).map(wordsOf)
      const [fromA, fromB] = [i, k]
      for (const [x, y] of likelyPairs(own, other)) {
        const parts = changedParts(own[x]!, other[y]!)
        if (!parts) continue
        unpaired(fromA + x, fromB + y)
        rows.push({
          // equal lines meet here where the search for them was given up
          kind: a[i] === b[k] ? 'same' : 'changed',
          before: { number: ++i, parts: parts[0] },
          after: { number: ++k, parts: parts[1] },
        })
      }
    }
    unpaired(nextA, nextB)
    if (i < a.length && k < b.length)
      rows.push({ kind: 'same', before: line(a[i]!, i++), after: line(b[k]!, k++) })
  }
  return rows
}

/** Which changed line became which: the one that has most of its words, in order. */
function likelyPairs(own: Words[], other: Words[]): [number, number][] {
  const flat = (lines: Words[]) => lines.flatMap(({ all }, at) => all.map((word) => ({ word, at })))
  const [mine, theirs] = [flat(own), flat(other)]
  const met = own.map(() => new Map<number, number>())
  for (const [x, y] of lcs(
    mine.map(({ word }) => word),
    theirs.map(({ word }) => word),
    MAX_WORD_EDITS,
  )) {
    const shared = met[mine[x]!.at]!
    const at = theirs[y]!.at
    shared.set(at, (shared.get(at) ?? 0) + weight(mine[x]!.word))
  }
  const pairs: [number, number][] = []
  met.forEach((shared, x) => {
    const last = pairs.at(-1)?.[1] ?? -1
    const best = [...shared].filter(([at]) => at > last).sort((p, q) => q[1] - p[1])[0]
    if (best?.[1]) pairs.push([x, best[0]])
  })
  // too different to search as a whole, or signs only: as many lines stand for each other in turn
  const found = pairs.length * 2 >= own.length
  return found || own.length !== other.length ? pairs : own.map((_, at) => [at, at])
}

/** The parts of two lines, or nothing when they have too little in common. */
function changedParts(own: Words, other: Words): [TextPart[], TextPart[]] | undefined {
  const pairs = lcs(own.all, other.all, MAX_WORD_EDITS)
  const shared = pairs.reduce((sum, [x]) => sum + weight(own.all[x]!), 0)
  if (shared < Math.max(own.letters, other.letters) * ALIKE) return undefined
  return [
    partsOf(own.all, new Set(pairs.map(([x]) => x))),
    partsOf(other.all, new Set(pairs.map(([, y]) => y))),
  ]
}

function partsOf(words: string[], kept: Set<number>): TextPart[] {
  const parts: TextPart[] = []
  words.forEach((text, at) => {
    // a space between two changed words belongs to them
    const between =
      at > 0 && at < words.length - 1 && !text.trim() && !kept.has(at - 1) && !kept.has(at + 1)
    const changed = between || !kept.has(at)
    const last = parts.at(-1)
    if (last?.changed === changed) last.text += text
    else parts.push({ text, changed })
  })
  return parts
}
