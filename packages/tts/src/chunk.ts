// SPDX-License-Identifier: Apache-2.0
/**
 * Text to chunks the model reads one at a time (docs/spec/tts.md, 2): one chunk a sentence,
 * so the first one is heard soon and each is levelled on its own; a sentence over the token
 * limit is cut at clause marks, then between words, packing as many as fit. A word is never
 * cut, and the words keep their spans, so word times map back to the text.
 */
import type { PhonemeWord } from './g2p/types'
import { MAX_TOKENS, tokenCount } from './tokenize'

const SENTENCE_END = /[.!?。！？…]/
const CLAUSE_MARK = /[,;:，；：、—]/

/** the words cut after each run of marks that `mark` matches */
function cutAfter(words: readonly PhonemeWord[], mark: RegExp): PhonemeWord[][] {
  const out: PhonemeWord[][] = [[]]
  words.forEach((word, i) => {
    out.at(-1)!.push(word)
    const next = words[i + 1]
    const ends = (w: PhonemeWord | undefined) => Boolean(w?.punct && mark.test(w.text))
    if (ends(word) && !ends(next) && next) out.push([])
  })
  return out
}

/** consecutive parts joined while they fit; a part that does not fit alone goes to `split` */
function pack(
  parts: PhonemeWord[][],
  max: number,
  split: (part: PhonemeWord[]) => PhonemeWord[][],
): PhonemeWord[][] {
  const out: PhonemeWord[][] = []
  let current: PhonemeWord[] = []
  for (const part of parts) {
    if (tokenCount([...current, ...part]) <= max) {
      current = [...current, ...part]
      continue
    }
    if (current.length) out.push(current)
    current = []
    if (tokenCount(part) <= max) current = part
    else {
      const pieces = split(part)
      current = pieces.pop() ?? []
      out.push(...pieces)
    }
  }
  if (current.length) out.push(current)
  return out
}

/**
 * The words in chunks: sentences, then clauses, then words, each chunk at most `max` tokens
 * (one word longer than that stays whole and is refused by the tokenizer). Chunks that
 * speak nothing are left out.
 */
export function chunkWords(words: readonly PhonemeWord[], max = MAX_TOKENS): PhonemeWord[][] {
  const byWord = (part: PhonemeWord[]) =>
    pack(
      part.map((w) => [w]),
      max,
      (w) => [w],
    )
  const byClause = (part: PhonemeWord[]) => pack(cutAfter(part, CLAUSE_MARK), max, byWord)
  return cutAfter(words, SENTENCE_END)
    .flatMap((sentence) => (tokenCount(sentence) <= max ? [sentence] : byClause(sentence)))
    .filter((chunk) => tokenCount(chunk) > 0)
}
