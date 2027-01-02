// SPDX-License-Identifier: Apache-2.0
// docs/spec/tools.md, Text
import { describe, expect, it } from 'vitest'
import {
  changeCase,
  compareTexts,
  countText,
  removeDuplicateLines,
  removeEmptyLines,
  sortLines,
  trimLines,
} from '../../src/text'
import { countWords } from '../../src/text/word-count'

describe('the counts of a text', () => {
  it('counts an English text', () => {
    const text = 'Dr. Smith didn’t pay $3.14 on a-b.com. Why?\n\n1. Buy milk, e.g. today!\n'
    expect(countText(text)).toEqual({
      // as Docs: 3.14, a-b.com and e.g. are two each
      words: 16,
      characters: text.length,
      charactersNoSpaces: text.replace(/\s/g, '').length,
      sentences: 3,
      paragraphs: 2,
      lines: 4,
      readingSeconds: 4,
    })
  })

  it('of nothing is zero', () => {
    expect(new Set(Object.values(countText('')))).toEqual(new Set([0]))
  })

  it('counts Chinese and Japanese by character, Korean by word and Thai by its dictionary', () => {
    expect(countText('我们明天去北京。你呢？').words).toBe(11)
    expect(countText('我们明天去北京。你呢？').sentences).toBe(2)
    expect(countText('東京へ行きます。').words).toBe(8)
    expect(countText('한국어 문서를 작성한다.').words).toBe(3)
    expect(countText('สวัสดีครับผมชื่อสมชาย').words).toBe(5)
  })

  it('has the words of Docs', () => {
    for (const text of [
      '按照 WHO 的要求，2025 年底前完成。',
      'สวัสดี ครับ',
      "it's a well-known 2026년",
    ])
      expect(countText(text).words).toBe(countWords(text))
  })

  it('takes what is read as one character for one', () => {
    expect(countText('👩‍💻').characters).toBe(1)
    expect(countText('👍🏽 é').characters).toBe(3)
    expect(countText('👍🏽 é').charactersNoSpaces).toBe(2)
  })

  it('takes an emoji for one character and a Windows line break for one', () => {
    expect(countText('a😀\r\nb').characters).toBe(4)
    expect(countText('a😀\r\nb').lines).toBe(2)
  })
})

describe('the case of a text', () => {
  it('follows the language', () => {
    expect(changeCase('istanbul ılık', 'upper', 'tr')).toBe('İSTANBUL ILIK')
    expect(changeCase('istanbul', 'title', 'tr')).toBe('İstanbul')
    expect(changeCase('DIŞ İŞLER', 'lower', 'tr')).toBe('dış işler')
    expect(changeCase('istanbul', 'upper', 'en')).toBe('ISTANBUL')
    expect(changeCase('Straße', 'upper', 'de')).toBe('STRASSE')
    expect(changeCase('ΟΔΟΣ ΣΟΦΟΣ.', 'lower', 'el')).toBe('οδος σοφος.')
    expect(changeCase('ΟΔΟΣ ΣΟΦΟΣ.', 'sentence', 'el')).toBe('Οδος σοφος.')
    expect(changeCase('het ijs', 'title', 'nl')).toBe('Het IJs')
    expect(changeCase('მთა', 'title', 'ka')).toBe('მთა')
  })

  it('writes an English title', () => {
    expect(changeCase('the lord of the rings: a tale to live by', 'title', 'en')).toBe(
      'The Lord of the Rings: A Tale to Live By',
    )
    expect(changeCase('why NASA doesn’t use an iPhone', 'title', 'en')).toBe(
      'Why NASA Doesn’t Use an iPhone',
    )
    expect(changeCase('STATE-OF-THE-ART NEWS', 'title', 'en')).toBe('State-of-the-Art News')
    expect(changeCase('l’homme de la mer', 'title', 'fr')).toBe('L’Homme De La Mer')
  })

  it('writes sentences', () => {
    expect(
      changeCase(
        '"HELLO," SAID MR. FOX. I THINK I’M AT EXAMPLE.COM! 3 apples.\nnext',
        'sentence',
        'en',
      ),
    ).toBe('"Hello," said mr. fox. I think I’m at example.com! 3 apples.\nNext')
    expect(changeCase('I.E. THIS', 'sentence', 'en')).toBe('I.e. this')
    expect(changeCase('ÉCOLE. ПРИВЕТ МИР', 'sentence', 'fr')).toBe('École. Привет мир')
  })
})

describe('the lines of a text', () => {
  it('sorts them by the language, with numbers by their value', () => {
    expect(sortLines('item 10\nItem 2\nitem 2\n', 'en')).toBe('item 2\nItem 2\nitem 10\n')
    expect(sortLines('zebra\nöl\nost', 'de')).toBe('öl\nost\nzebra')
    expect(sortLines('zebra\nöl\nost', 'sv')).toBe('ost\nzebra\nöl')
    expect(sortLines('1.5\nx\n-3\n1.25\n10', 'en')).toBe('-3\n1.25\n1.5\n10\nx')
    expect(sortLines('a\r\nc\r\nb', 'en', true)).toBe('c\r\nb\r\na')
  })

  it('compares numbers of any length, and keeps blank lines first in both directions', () => {
    expect(sortLines('9007199254740993\n9007199254740992\n1e3', 'en')).toBe(
      '1e3\n9007199254740992\n9007199254740993',
    )
    expect(sortLines('0.10000000000000000001\n0.1', 'en')).toBe('0.1\n0.10000000000000000001')
    expect(sortLines('a\n\n5\nb', 'en')).toBe('\n5\na\nb')
    expect(sortLines('a\n\n5\nb', 'en', true)).toBe('\nb\na\n5')
  })

  it('removes what is there twice, what is empty and the spaces around', () => {
    expect(removeDuplicateLines('b\na\n\nb\n\na')).toBe('b\na\n\n')
    expect(removeEmptyLines('a\n\n  \nb\n')).toBe('a\nb\n')
    expect(removeEmptyLines('\n\n')).toBe('')
    expect(trimLines('  a \n\tb')).toBe('a\nb')
  })
})

describe('two texts compared', () => {
  const shown = (before: string, after: string) =>
    compareTexts(before, after).map(({ kind, before, after }) => {
      const side = (line: typeof before) =>
        line &&
        `${line.number}:${line.parts.map((p) => (p.changed ? `[${p.text}]` : p.text)).join('')}`
      return [kind, side(before), side(after)]
    })

  it('tells lines and the words within them', () => {
    expect(
      shown('one\nthe big dog ran\nthree', 'one\na new line\nthe small dog ran\nthree\n'),
    ).toEqual([
      ['same', '1:one', '1:one'],
      ['added', undefined, '2:[a new line]'],
      ['changed', '2:the [big] dog ran', '3:the [small] dog ran'],
      ['same', '3:three', '4:three'],
    ])
  })

  it('takes lines with too little in common for one removed and one added', () => {
    expect(shown('a cat slept', 'my brother has a boat')).toEqual([
      ['removed', '1:[a cat slept]', undefined],
      ['added', undefined, '1:[my brother has a boat]'],
    ])
  })

  it('finds the words of Chinese', () => {
    expect(shown('我们明天去北京', '我们明天去上海')).toEqual([
      ['changed', '1:我们明天去[北京]', '1:我们明天去[上海]'],
    ])
  })

  it('does not see the kind of line break, and nothing in nothing', () => {
    expect(shown('a\r\nb', 'a\nb\n').map(([kind]) => kind)).toEqual(['same', 'same'])
    expect(compareTexts('', '')).toEqual([])
    expect(shown('', 'a')).toEqual([['added', undefined, '1:[a]']])
  })

  it('knows equal lines among more differences than it searches', () => {
    const lines = Array.from({ length: 5000 }, (_, at) => `line number ${at}`)
    const after = lines.map((line, at) => (at % 2 ? line : `${line} more`))
    const kinds = compareTexts(lines.join('\n'), after.join('\n')).map(({ kind }) => kind)
    expect(kinds).toEqual(lines.map((_, at) => (at % 2 ? 'same' : 'changed')))
  })

  it('gives both texts back, whatever they are', () => {
    let seed = 7
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below
    const text = () =>
      Array.from({ length: random(9) }, () =>
        Array.from({ length: random(5) }, () => 'ab cd'[random(5)]).join(''),
      ).join('\n')
    for (let n = 0; n < 500; n++) {
      const [before, after] = [`${text()}.`, `${text()}.`]
      const rows = compareTexts(before, after)
      const side = (own: 'before' | 'after') =>
        rows.flatMap((row) => row[own]?.parts.map((p) => p.text).join('') ?? []).join('\n')
      const numbers = rows.flatMap((row) => row.before?.number ?? [])
      expect([side('before'), side('after')]).toEqual([before, after])
      expect(numbers).toEqual(numbers.map((_, at) => at + 1))
    }
  })
})
