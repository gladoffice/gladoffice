// SPDX-License-Identifier: Apache-2.0
// Bullets and numbering (docs/spec/editors.md, Bullets and numbering).
import { decodeSymbolChar } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { romanNumeral } from '../utils/roman'
import { createText } from '../utils/factory'
import { autoNumber, formatNumber, listMarker, paragraphMarkers } from './list'

describe('list markers follow the numbering style and start', () => {
  it('formats numbers as PowerPoint does', () => {
    expect([1, 4, 9, 14].map((n) => formatNumber(n, 'romanUcPeriod'))).toEqual([
      'I.',
      'IV.',
      'IX.',
      'XIV.',
    ])
    expect([1, 2, 27].map((n) => formatNumber(n, 'alphaLcParenR'))).toEqual(['a)', 'b)', 'aa)'])
    expect(formatNumber(3, 'arabicParenR')).toBe('3)')
    expect(formatNumber(3)).toBe('3.')
  })
  it('writes lowercase Roman digits for fractional and extended list numbers', () => {
    expect([0.5, 4.5, 4000, 5019].map(romanNumeral)).toEqual(['', 'iv', 'mmmm', 'mmmmmxix'])
  })
  it('keeps the Roman range of each list style', () => {
    expect(formatNumber(0, 'romanUcPeriod')).toBe('.')
    expect(formatNumber(3999, 'romanLcPeriod')).toBe('mmmcmxcix.')
    expect(formatNumber(4004, 'romanUcPeriod')).toBe('MMMMIV.')
    expect(autoNumber(3999, 'romanUcPlain')).toBe('MMMCMXCIX')
    expect(autoNumber(4000, 'romanLcPlain')).toBe('4000')
  })
  it('a box starts where it says, and bullets take their symbol', () => {
    const numbered = createText({
      listStyle: 'number',
      numberStyle: 'alphaUcPeriod',
      numberStart: 3,
    })
    expect([1, 2].map((i) => listMarker(numbered, i))).toEqual(['C.', 'D.'])
    expect(listMarker(createText({ listStyle: 'bullet', bulletChar: '➢' }), 1)).toBe('➢')
    expect(listMarker(createText({ listStyle: 'bullet' }), 1)).toBe('•')
  })
})

describe('imported markers', () => {
  const m = (numType?: string, startAt?: number) => ({
    text: numType ? '?' : '•',
    x: 0,
    indent: 40,
    width: 10,
    height: 10,
    ...(numType ? { numType } : {}),
    ...(startAt ? { startAt } : {}),
  })
  const p = (text: string, marker?: ReturnType<typeof m>, level?: number) => ({
    runs: [{ text }],
    ...(marker ? { marker } : {}),
    ...(level ? { level } : {}),
  })
  it('markers are counted as PowerPoint counts them', () => {
    expect(
      paragraphMarkers([
        p('one', m('arabicPeriod')),
        p('', m('arabicPeriod')),
        p('two', m('arabicPeriod')),
        p('a', m('alphaLcParenBoth'), 1),
        p('b', m('alphaLcParenBoth'), 1),
        p('three', m('arabicPeriod')),
        p('four', m('romanUcPeriod', 4)),
        p('five', m('romanUcPeriod', 4)),
        p('circled', m('circleNumDbPlain')),
        p('bullet', m()),
        p('again', m('circleNumDbPlain')),
        p('plain'),
        p('restart', m('arabicPeriod')),
      ]),
    ).toEqual(['1.', '', '2.', '(a)', '(b)', '3.', 'IV.', 'V.', '①', '•', '①', undefined, '1.'])
  })
  it('an outer paragraph restarts the levels below it', () => {
    expect(
      paragraphMarkers([
        p('one', m('arabicPeriod')),
        p('a', m('alphaLcPeriod'), 1),
        p('two', m('arabicPeriod')),
        p('a again', m('alphaLcPeriod'), 1),
      ]),
    ).toEqual(['1.', 'a.', '2.', 'a.'])
  })
  it('formats every PowerPoint scheme family', () => {
    expect(
      [
        'arabicParenBoth',
        'romanLcParenR',
        'alphaUcPeriod',
        'arabicPlain',
        'circleNumWdBlackPlain',
        'arabicDbPeriod',
        'ea1ChsPeriod',
      ].map((s) => autoNumber(12, s)),
    ).toEqual(['(12)', 'xii)', 'L.', '12', '⓬', '１２.', '十二.'])
    expect(autoNumber(21, 'circleNumDbPlain')).toBe('21')
  })
})

it('Wingdings bullets draw as the symbols Docs draws, and stay Wingdings in the document', () => {
  const at = { x: 0, indent: 40, width: 0, height: 0 }
  const drawn = (text: string, fontFamily = 'Wingdings') =>
    paragraphMarkers([{ runs: [{ text: 'one' }], marker: { text, fontFamily, ...at } }])[0]
  for (const [font, letters] of [
    ['Wingdings', 'lnuqv\x9e\x9f§¨Øü'],
    ['Wingdings 2', '\x96\x97\x9e¡¤'],
  ] as const)
    for (const letter of letters) {
      const code = letter.codePointAt(0)!
      const symbol = decodeSymbolChar(font, code)
      expect(drawn(letter, font), letter).toBe(symbol)
      expect(drawn(String.fromCodePoint(0xf000 + code), font), `F0xx ${letter}`).toBe(symbol)
    }
  expect(drawn('n')).toBe('■')
  // another code, another font: as it is
  expect(drawn('\uf04a')).toBe('\uf04a')
  expect(drawn('n', 'Arial')).toBe('n')
})

it('the line after a soft break neither counts nor restarts', () => {
  const m = (soft?: boolean) => ({
    text: '',
    x: 0,
    indent: 40,
    width: 0,
    height: 0,
    ...(soft ? { soft } : { numType: 'arabicPeriod' }),
  })
  expect(
    paragraphMarkers([
      { runs: [{ text: 'one' }], marker: m() },
      { runs: [{ text: 'line two' }], marker: m(true) },
      { runs: [{ text: 'two' }], marker: m() },
    ]),
  ).toEqual(['1.', '', '2.'])
})
