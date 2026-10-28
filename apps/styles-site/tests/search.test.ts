// SPDX-License-Identifier: Apache-2.0
// Search (docs/spec/styles-site.md, Search).
import { expect, it } from 'vitest'
import { entryOf, fold, matches } from '../src/lib/search-core'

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
