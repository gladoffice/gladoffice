// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2 and 10: text to chunks the model reads.
import { describe, expect, it } from 'vitest'
import type { PhonemeWord } from '../src/g2p/types'
import { chunkWords } from '../src/chunk'
import { tokenCount } from '../src/tokenize'

/** words of a sentence-like string: letters are words (phonemes = the word), marks are punct */
function words(text: string): PhonemeWord[] {
  const out: PhonemeWord[] = []
  for (const m of text.matchAll(/[a-z]+|[.,!?;]/g)) {
    const punct = !/[a-z]/.test(m[0])
    out.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      phonemes: m[0],
      join: ' ',
      ...(punct ? { punct } : {}),
    })
  }
  return out
}

const text = (chunk: PhonemeWord[]) => chunk.map((w) => w.text).join(' ')

describe('chunk', () => {
  it('splits at sentence ends and keeps every chunk under the token limit', () => {
    expect(chunkWords(words('one two. three four! five?')).map(text)).toEqual([
      'one two .',
      'three four !',
      'five ?',
    ])
    // a long sentence: at clause marks, packing as many clauses as fit
    const long = words('aaaa bbbb, cccc dddd, eeee ffff, gggg.')
    const chunks = chunkWords(long, 24)
    expect(chunks.map(text)).toEqual(['aaaa bbbb , cccc dddd ,', 'eeee ffff , gggg .'])
    for (const chunk of chunks) expect(tokenCount(chunk)).toBeLessThanOrEqual(24)
    // nothing is lost or reordered
    expect(chunks.flat()).toEqual(long)
    // a run of marks stays with its sentence
    expect(chunkWords(words('really?! yes.')).map(text)).toEqual(['really ? !', 'yes .'])
  })

  it('never cuts inside a word', () => {
    // a clause over the limit is cut between words
    const long = words('alpha beta gamma delta epsilon zeta eta theta.')
    const chunks = chunkWords(long, 12)
    for (const chunk of chunks) expect(tokenCount(chunk)).toBeLessThanOrEqual(12)
    expect(chunks.flat()).toEqual(long)
    expect(chunks.every((c) => c.every((w) => long.includes(w)))).toBe(true)
    // a single word longer than the limit stays whole
    expect(chunkWords(words('abcdefghijklmnop'), 8)).toEqual([words('abcdefghijklmnop')])
    // nothing to say: no chunk
    expect(chunkWords([])).toEqual([])
  })
})
