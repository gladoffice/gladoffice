// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-offline.md, Marks.
import { expect, it } from 'vitest'
import { fromEngine, toEngine } from '../src/marks'

it('marks become tags, and what reads like one in the text stays text', () => {
  expect(toEngine('A & B < C')).toEqual({ text: 'A & B < C', html: false })
  expect(toEngine('<1>R&D </1><2>x < 3</2><3/>')).toEqual({
    text: '<b i="1">R&amp;D </b><b i="2">x &lt; 3</b><img i="3">',
    html: true,
  })
})

it('marks come back in another order, with the text between them', () => {
  expect(
    fromEngine(
      '<1>The </1><2>net income</2><3> rose</3>',
      '<b i="1">Le</b> <b i="2">résultat net</b> <b i="3">a augmenté</b> &amp; plus',
    ),
  ).toBe('<1>Le </1><2>résultat net </2><3>a augmenté & plus</3>')
})

it('a mark that came back twice keeps its longest words, and the rest is not lost', () => {
  expect(
    fromEngine(
      '<1>公司</1><2>净利润</2>',
      '<b i="1">Le</b> <b i="2">bénéfice net</b> <b i="1">de la société</b>',
    ),
  ).toBe('Le <2>bénéfice net </2><1>de la société</1>')
})

it('a mark that is missing comes back empty, a thing in the line at its place', () => {
  expect(fromEngine('<1>One</1><2/><3> two</3>', '<b i="1">Un</b><b i="3"> deux</b>')).toBe(
    '<1>Un</1><2/><3> deux</3>',
  )
  expect(fromEngine('<1>One</1><2> two</2>', '<b i="2">Deux</b>')).toBe('<1></1><2>Deux</2>')
  expect(fromEngine('<1>One</1><2/>', '<b i="1">Un</b><img i="2"><img i="2">')).toBe(
    '<1>Un</1><2/>',
  )
})

it('a word or number is not torn in two formats, unless it was', () => {
  expect(
    fromEngine(
      '<1>rose by </1><2>12.5%</2><3> in</3>',
      '<b i="1">de </b><b i="2">12,</b><b i="3">5% au</b>',
    ),
  ).toBe('<1>de </1><2>12,5%</2><3> au</3>')
  expect(fromEngine('<1>H</1><2>2</2><3>O</3>', '<b i="1">H</b><b i="2">2</b><b i="3">O</b>')).toBe(
    '<1>H</1><2>2</2><3>O</3>',
  )
  expect(fromEngine('<1>net </1><2>profit</2>', '<b i="1">净</b><b i="2">利润</b>')).toBe(
    '<1>净</1><2>利润</2>',
  )
})
