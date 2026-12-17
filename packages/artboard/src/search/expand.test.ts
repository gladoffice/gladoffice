// SPDX-License-Identifier: Apache-2.0
// The query's positions (docs/spec/libraries.md, 9, Positions); the real lexicon's cases are in
// packages/templates/src/lexicon.test.ts.
import { expect, it } from 'vitest'
import { queryExpansion } from './expand'

it('a word typed with diacritics is a stop word only as written', () => {
  // bảng "table" folds to bằng "by"
  const expansion = queryExpansion({ table: ['bảng'] })
  const texts = (query: string) => expansion.slots(query, ['vi', 'en']).map((slot) => slot.text)
  expect(texts('bảng của tôi')).toEqual(['bang', 'toi'])
  // without stop-word languages nothing is dropped but the Latin function words
  expect(expansion.slots('bảng của tôi').map((slot) => slot.text)).toEqual(['bang', 'cua', 'toi'])
})
