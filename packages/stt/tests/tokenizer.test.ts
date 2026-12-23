// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { parseVocab, specials, suppressedTokens, tokenizer } from '../src/tokenizer'

/** a tiny byte-level vocabulary: the 256 bytes, then a few merges (ranks in merge order) */
function tinyVocab(merges: string[]): Uint8Array[] {
  const out = Array.from({ length: 256 }, (_, b) => Uint8Array.of(b))
  const encoder = new TextEncoder()
  for (const m of merges) out.push(encoder.encode(m))
  return out
}

describe('tokenizer', () => {
  it('special tokens follow the vocabulary size', () => {
    const base = specials(51865)
    expect(base).toMatchObject({ eot: 50257, sot: 50258, transcribe: 50359, noTimestamps: 50363 })
    expect(base.timestampBegin).toBe(50364)
    const v3 = specials(51866)
    expect(v3).toMatchObject({ languages: 100, transcribe: 50360, timestampBegin: 50365 })
  })

  it('encodes and decodes text round trip', () => {
    const tok = tokenizer(tinyVocab(['he', 'll', 'hell', 'hello', ' w', ' wo']), 51865)
    const tokens = tok.encode('hello world, 你好')
    expect(tokens[0]).toBe(256 + 3)
    expect(tokens[1]).toBe(256 + 5)
    expect(tok.decode(tokens)).toBe('hello world, 你好')
    expect(tok.languageToken('zh')).toBe(50260)
    expect(tok.languageToken('yue')).toBeUndefined()
  })

  it('parses the tiktoken file, its empty token included', () => {
    const vocab = parseVocab('IQ== 0\nIg== 1\n= 2\n')
    expect([...vocab[0]!]).toEqual([33])
    expect(vocab[2]!.length).toBe(0)
  })

  it('splits words on spaces and on characters for Chinese', () => {
    const tok = tokenizer(tinyVocab([' hi', ' there', '.']), 51865)
    const en = tok.encode(' hi there.')
    expect(tok.splitWords([...en, 50257], 'en').words).toEqual([' hi', ' there', '.', ''])
    // each character is three UTF-8 bytes: one word once all three arrived
    const zh = tok.encode('你好')
    expect(zh.length).toBe(6)
    expect(tok.splitWords(zh, 'zh').words).toEqual(['你', '好'])
  })

  it('suppresses non-speech symbols and the task tokens', () => {
    const tok = tokenizer(tinyVocab([' -', " '"]), 51865)
    const suppressed = suppressedTokens(tok)
    expect(suppressed.has('#'.charCodeAt(0))).toBe(true)
    expect(suppressed.has(tok.encode(' -')[0]!)).toBe(true)
    expect(suppressed.has(50359)).toBe(true)
    expect(suppressed.has('a'.charCodeAt(0))).toBe(false)
  })
})
