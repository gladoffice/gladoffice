// SPDX-License-Identifier: Apache-2.0
// Search (docs/spec/styles-site.md, Search).
import { expect, it } from 'vitest'
// TODO(arch): use @gladoffice/artboard exports after the Tailwind merge (check-imports)
import { queryExpansion } from '../../../packages/artboard/src/search/expand'
import { entryOf, fold, matches } from '../src/lib/search-core'
import { styleSynonyms } from '../src/lib/synonyms'

it('search finds a style by any of its names, folded', () => {
  const entries = [
    entryOf('ink-wash', '水墨画', ['水墨'], ['Ink wash painting', 'sumi-e']),
    entryOf('art-nouveau', 'Art nouveau', ['Jugendstil'], []),
    entryOf('woodcut', 'Gravure sur bois', ['xylographie'], ['Linocut and woodcut']),
  ]
  const ids = (q: string) => matches(entries, fold(q)).map((e) => e[0])
  expect(ids('水墨')).toEqual(['ink-wash'])
  expect(ids('SUMI E')).toEqual(['ink-wash'])
  expect(ids('jugendstil')).toEqual(['art-nouveau'])
  expect(ids('gravure')).toEqual(['woodcut'])
  // accents and case fold: "Gravure sur bois" and "xylographie" from "XYLOGRAPHIE"
  expect(ids('XYLOGRAPHIE')).toEqual(['woodcut'])
  expect(ids('nouvéau')).toEqual(['art-nouveau'])
  // the English name in another language's page
  expect(ids('linocut')).toEqual(['woodcut'])
  expect(ids('')).toEqual([])
  expect(ids('zzz')).toEqual([])
})

// owner decision, 2026-11-09: synonyms from the template search's lexicon
const styles = [
  entryOf('rage-comic', '暴走漫画', ['搞笑脸漫画', '夸张'], ['Rage comic', 'funny face comic']),
  entryOf('pop-art', '波普艺术', ['幽默'], ['Pop art']),
  entryOf('ink-wash', '水墨画', ['写意'], ['Ink wash painting']),
]

it('a synonym from the lexicon finds a style whose words have only another word for it', () => {
  const expansion = queryExpansion({ humor: ['幽默', '搞笑'], funny: ['滑稽', 'lustig'] })
  const ids = (q: string) => matches(styles, fold(q), expansion).map((e) => e[0])
  expect(ids('滑稽')).toEqual(['rage-comic'])
  expect(ids('LUSTIG')).toEqual(['rage-comic'])
  expect(ids('humor').sort()).toEqual(['pop-art', 'rage-comic'])
  // without synonyms, as before
  expect(matches(styles, fold('滑稽')).map((e) => e[0])).toEqual([])
  expect(ids('zzz')).toEqual([])
})

it('exact hits rank above synonym hits', () => {
  const expansion = queryExpansion({ humor: ['幽默', '搞笑'] })
  const ids = (q: string) => matches(styles, fold(q), expansion).map((e) => e[0])
  expect(ids('幽默')).toEqual(['pop-art', 'rage-comic'])
  expect(ids('搞笑')).toEqual(['rage-comic', 'pop-art'])
})

it('the synonyms file keeps only the concepts that can matter for styles', () => {
  const synonyms = styleSynonyms(styles, [
    { humor: ['幽默', '搞笑'], bakery: ['面包店'], ink: ['墨'] },
    { 'pop art': ['Popart', 'pop-art'], funny: [], tax: ['impôt'] },
  ])
  // humor: its words occur; ink and pop art: the English name occurs; bakery and tax: no
  // word occurs; funny: no other word to offer. Words are folded as the index is
  expect(synonyms).toEqual({ humor: ['幽默', '搞笑'], ink: ['墨'], 'pop art': ['popart'] })
})
