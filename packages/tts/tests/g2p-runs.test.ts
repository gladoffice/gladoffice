// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 2: text to phoneme words, the language runs (the G2Ps are stubs here).
import { describe, expect, it, vi } from 'vitest'
import { phonemize, type G2P } from '../src/g2p'
import type { PhonemeWord } from '../src/g2p/types'

/** a stub G2P: one word a whitespace-separated piece, its phonemes tagged by language */
const stub =
  (tag: string) =>
  (text: string): PhonemeWord[] =>
    [...text.matchAll(/\S+/g)].map((m) => ({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length,
      phonemes: `${tag}(${m[0]})`,
      join: '',
    }))

const g2p = (): G2P => ({ zh: vi.fn(stub('zh')), en: vi.fn(stub('en')) })

describe('language runs', () => {
  it('reads Chinese text with the Chinese G2P, which gets the English one', () => {
    const both = g2p()
    const words = phonemize('用 GladOffice 写', 'zh', both)
    expect(both.zh).toHaveBeenCalledWith('用 GladOffice 写', both.en)
    expect(words).toHaveLength(3)
  })

  it('cuts English text into runs and keeps every span in the whole text', () => {
    const both = g2p()
    const text = 'Say 你好 on 2026年 now'
    const words = phonemize(text, 'en', both)
    expect(words.map((w) => w.phonemes)).toEqual([
      'en(Say)',
      'zh(你好)',
      'en(on)',
      'zh(2026年)',
      'en(now)',
    ])
    for (const w of words) expect(text.slice(w.start, w.end)).toBe(w.text)
    // a run's last word is followed by a space; the very last keeps its own join
    expect(words.map((w) => w.join)).toEqual([' ', ' ', ' ', ' ', ''])
  })
})
