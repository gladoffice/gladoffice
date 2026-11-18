// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2 and 10: phonemes to the model's token ids.
import { describe, expect, it } from 'vitest'
import { phonemeString, type PhonemeWord } from '../src/g2p/types'
import { MAX_TOKENS, tokenCount, tokenize, tokenizeWords, VOCAB } from '../src/tokenize'

const word = (phonemes: string, join: PhonemeWord['join'] = ' ', punct = false): PhonemeWord => ({
  text: phonemes,
  start: 0,
  end: phonemes.length,
  phonemes,
  join,
  ...(punct ? { punct } : {}),
})

describe('tokenize', () => {
  it("maps phonemes to the model's ids and pads both ends", () => {
    // ids from the export's config.json
    expect(tokenize('həlˈO.')).toEqual([0, 50, 83, 54, 156, 31, 4, 0])
    expect(tokenize('ㄏ万1')).toEqual([0, 88, 161, 171, 0])
    // a symbol the model does not know is dropped, as the export's tokenizer does
    expect(tokenize('a#b')).toEqual([0, 43, 44, 0])
    expect(VOCAB.size).toBe(171)
    expect(VOCAB.get('ᵻ')).toBe(177)
    expect(VOCAB.get('̃')).toBe(17)
  })

  it('refuses more than 510 tokens', () => {
    expect(tokenize('a'.repeat(MAX_TOKENS))).toHaveLength(512)
    expect(() => tokenize('a'.repeat(MAX_TOKENS + 1))).toThrow(RangeError)
  })

  it('reads words as phonemeString writes them and keeps each word span', () => {
    const words = [
      word('', ' '),
      word('ㄋ1', '/'),
      word('ㄏ3', ''),
      word(',', ' ', true),
      word('ab', ' '),
    ]
    const { ids, spans } = tokenizeWords(words)
    expect(ids).toEqual(tokenize(phonemeString(words)))
    expect(tokenCount(words)).toBe(ids.length - 2)
    // ㄋ1 is tokens 1-2, the '/' join token 3 belongs to no word, ㄏ3 is 4-5
    expect(spans.map((s) => [s.first, s.end])).toEqual([
      [1, 1],
      [1, 3],
      [4, 6],
      [6, 7],
      [8, 10],
    ])
  })
})
