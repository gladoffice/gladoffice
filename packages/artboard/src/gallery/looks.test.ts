// SPDX-License-Identifier: Apache-2.0
// The gallery's Style and Looks filters (docs/spec/shell.md, Home › Templates › Gallery filters).
import { describe, expect, it } from 'vitest'
import type { TemplateMeta } from '../types'
import { countIds, lookChoices, withLooks, withStyle, withTag } from './looks'

const meta = (id: string, styles?: string[], looks?: string[]) =>
  ({
    id,
    name: id,
    category: 'poster',
    tags: [],
    width: 1,
    height: 1,
    palette: [],
    styles,
    looks,
  }) as TemplateMeta

const index = [
  meta('a', ['woodcut'], ['full-bleed', 'still-life']),
  meta('b', ['woodcut', 'ink-wash'], ['still-life']),
  meta('c', ['ink-wash'], ['typographic']),
  meta('d'),
]
const ids = (list: TemplateMeta[]) => list.map((m) => m.id)

describe('gallery filters', () => {
  it('a template matches any of the chosen looks; none chosen keeps every template', () => {
    expect(ids(withLooks(index, []))).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(withLooks(index, ['full-bleed']))).toEqual(['a'])
    expect(ids(withLooks(index, ['full-bleed', 'typographic']))).toEqual(['a', 'c'])
  })

  it('the style filter keeps the templates in that style; no style keeps every template', () => {
    expect(ids(withStyle(index, undefined))).toEqual(['a', 'b', 'c', 'd'])
    expect(ids(withStyle(index, 'ink-wash'))).toEqual(['b', 'c'])
  })

  it('counts each style and look over the templates given', () => {
    expect(countIds(index, 'styles')).toEqual(
      new Map([
        ['woodcut', 2],
        ['ink-wash', 2],
      ]),
    )
    expect(countIds(withStyle(index, 'ink-wash'), 'looks')).toEqual(
      new Map([
        ['still-life', 1],
        ['typographic', 1],
      ]),
    )
  })

  it('lists the named looks most used first, then by name, and keeps chosen ones at 0', () => {
    const names = { 'full-bleed': 'Full bleed', 'still-life': 'Still life', typographic: 'Typo' }
    const counts = countIds(withStyle(index, 'ink-wash'), 'looks')
    expect(lookChoices(counts, names, 'en', ['full-bleed'])).toEqual([
      { id: 'still-life', name: 'Still life', count: 1 },
      { id: 'typographic', name: 'Typo', count: 1 },
      { id: 'full-bleed', name: 'Full bleed', count: 0 },
    ])
    // a look without a name in the file is not offered
    expect(lookChoices(new Map([['nameless', 3]]), names, 'en')).toEqual([])
  })

  it('the tag filter keeps templates with the tag in any of their languages', () => {
    const tagged = [
      { ...meta('own'), tags: ['Noir', 'blue'] },
      { ...meta('translated'), tags: ['schwarz'] },
      { ...meta('other'), tags: ['red'] },
    ]
    const translated = { translated: ['noir', '黑色电影'], other: ['rouge'] }
    expect(withTag(tagged, 'noir', translated).map((m) => m.id)).toEqual(['own', 'translated'])
    expect(withTag(tagged, '黑色电影', translated).map((m) => m.id)).toEqual(['translated'])
    // until the translated tags are in, the own ones
    expect(withTag(tagged, 'NOIR').map((m) => m.id)).toEqual(['own'])
    expect(withTag(tagged, undefined)).toBe(tagged)
  })
})
