// SPDX-License-Identifier: Apache-2.0

/**
 * Where a sentence may end: a line break, a full stop of Chinese or Japanese wherever it stands,
 * another only before a space or the end (`3.14` and `example.com` go on), each with the closing
 * marks behind it.
 */
const END = /\n|[。！？｡]+["'’”)\]}»›」』）]*|[.!?…؟۔।]+["'’”)\]}»›」』）]*(?=\s|$)/gu

/** Short forms whose full stop is part of the word; `e.g.` and `J. Smith` are told by their shape. */
const SHORT_FORMS = new Set(
  'mr mrs ms dr prof st jr sr vs etc inc ltd co dept fig approx al cf ca'.split(' '),
)

/** `text` in pieces that make it up again: a sentence each, or what stands between two. */
export function sentencePieces(text: string): string[] {
  const pieces: string[] = []
  let start = 0
  for (const end of text.matchAll(END)) {
    if (end[0] === '.' && !closes(text, start, end.index)) continue
    const next = end.index + end[0].length
    pieces.push(text.slice(start, next))
    start = next
  }
  if (start < text.length) pieces.push(text.slice(start))
  return pieces
}

/** whether the full stop at `at` ends the sentence that began at `start` */
function closes(text: string, start: number, at: number): boolean {
  const word = /\p{L}+$/u.exec(text.slice(Math.max(start, at - 12), at))?.[0]
  if (word) return word.length > 1 && !SHORT_FORMS.has(word.toLowerCase())
  // `1. Buy milk` is one sentence
  return !/^\s*\p{N}+$/u.test(text.slice(start, at))
}

export const countSentences = (text: string): number =>
  sentencePieces(text).filter((piece) => /[\p{L}\p{N}]/u.test(piece)).length
