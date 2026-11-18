// SPDX-License-Identifier: Apache-2.0
/**
 * The Chinese G2P against misaki ZHG2P(version="1.1") run with the same data
 * (fixtures/g2p-zh.json, written by tools/tts/zh/golden.py; docs/spec/tts.md, 3). Cases with
 * a "reason" are where we differ from misaki on purpose; their expectation was checked by hand.
 * English runs come from a stub that returns the phonemes misaki's English G2P gave.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { phonemeString, type EnglishG2P } from '../src/g2p/types'
import { loadZhData, zhG2P } from '../src/g2p/zh'
import { cardinal, normalize } from '../src/g2p/zh/normalize'

const here = dirname(fileURLToPath(import.meta.url))
const FILES = join(here, '../files/zh')
const present = ['dict.txt', 'phrases.txt', 'chars.txt'].every((f) => existsSync(join(FILES, f)))
if (!present)
  console.warn(
    `g2p-zh: ${FILES} is missing (run node tools/tts/zh/build.mjs); the golden tests are skipped`,
  )

interface Case {
  cat: string
  text: string
  expected: string
  en?: Record<string, string>
  reason?: string
}
const fixture = JSON.parse(readFileSync(join(here, 'fixtures/g2p-zh.json'), 'utf8')) as {
  cases: Case[]
}

const stub =
  (recorded: Record<string, string> = {}): EnglishG2P =>
  (text) => {
    const phonemes = recorded[text]
    if (phonemes === undefined) throw new Error(`no recorded English for "${text}"`)
    return [{ text, start: 0, end: text.length, phonemes, join: '' }]
  }

describe.skipIf(!present)('Chinese G2P golden set', () => {
  const data = present
    ? loadZhData({
        dict: readFileSync(join(FILES, 'dict.txt')),
        phrases: readFileSync(join(FILES, 'phrases.txt'), 'utf8'),
        chars: readFileSync(join(FILES, 'chars.txt'), 'utf8'),
      })
    : undefined

  for (const cat of [...new Set(fixture.cases.map((c) => c.cat))]) {
    it.each(fixture.cases.filter((c) => c.cat === cat).map((c) => [c.text, c] as const))(
      `${cat}: %s`,
      (_, c) => {
        const words = zhG2P(c.text, data!, stub(c.en))
        expect(phonemeString(words)).toBe(c.expected)
        // the words point back at the text as written, in order, and cover everything but spaces
        let at = 0
        for (const w of words) {
          expect(w.start).toBeGreaterThanOrEqual(at)
          expect(w.end).toBeGreaterThan(w.start)
          expect(w.text).toBe(c.text.slice(w.start, w.end))
          expect(c.text.slice(at, w.start).trim()).toBe('')
          at = w.end
        }
        expect(c.text.slice(at).trim()).toBe('')
      },
    )
  }

  it('keeps a number written as digits as one word', () => {
    const words = zhG2P('2026年', data!, stub())
    expect(words.map((w) => w.text)).toEqual(['2026年'])
  })

  it('marks punctuation', () => {
    const words = zhG2P('你好，世界。', data!, stub())
    expect(words.filter((w) => w.punct).map((w) => w.text)).toEqual(['，', '。'])
  })

  it('returns nothing for blank text', () => {
    expect(zhG2P('  ', data!, stub())).toEqual([])
  })
})

describe('Chinese number reading', () => {
  it('reads cardinals as cn2an does', () => {
    expect(cardinal('10086')).toBe('一万零八十六')
    expect(cardinal('110')).toBe('一百一十')
    expect(cardinal('100010')).toBe('十万零一十')
    expect(cardinal('1400000000')).toBe('十四亿')
    expect(cardinal('0')).toBe('零')
  })

  it.each([
    ['2026年11月18日', '二零二六年十一月十八日'],
    ['2026-11-18', '二零二六年十一月十八日'],
    ['11/18', '十一月十八日'],
    ['1/3', '三分之一'],
    ['14:05', '十四点零五分'],
    ['¥12.50', '十二元五角'],
    ['¥12.05', '十二元零五分'],
    ['$3', '三美元'],
    ['42.5%', '百分之四十二点五'],
    ['3.14', '三点一四'],
    ['13800138000', '幺三八零零幺三八零零零'],
    ['2个', '两个'],
    ['第2个', '第二个'],
    ['2月', '二月'],
    ['2000人', '两千人'],
    ['3-5个', '三到五个'],
    ['-5度', '负五度'],
  ])('%s reads %s', (text, read) => {
    expect(normalize(text).text).toBe(read)
  })
})
