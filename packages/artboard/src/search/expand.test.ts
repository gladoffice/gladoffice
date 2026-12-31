// SPDX-License-Identifier: Apache-2.0
// The query's positions (docs/spec/libraries.md, 9, Positions); the real lexicon's cases are in
// packages/templates/src/lexicon.test.ts.
import { expect, it } from 'vitest'
import { queryExpansion } from './expand'

it('one Chinese character left after a known word is no word of its own', () => {
  const expansion = queryExpansion({ technology: ['科技'], 'product launch': ['产品发布'] })
  const texts = (query: string) => expansion.slots(query).map((slot) => slot.text)
  expect(texts('科技产品发布会')).toEqual(['科技', '产品发布'])
  // alone, first, or longer, it is what the user asks for
  expect(texts('会')).toEqual(['会'])
  expect(texts('会产品发布')).toEqual(['会', '产品发布'])
  expect(texts('产品发布海报')).toEqual(['产品发布', '海报'])
})

it('a word typed with diacritics is a stop word only as written', () => {
  // bảng "table" folds to bằng "by"
  const expansion = queryExpansion({ table: ['bảng'] })
  const texts = (query: string) => expansion.slots(query, ['vi', 'en']).map((slot) => slot.text)
  expect(texts('bảng của tôi')).toEqual(['bang', 'toi'])
  // without stop-word languages nothing is dropped but the Latin function words
  expect(expansion.slots('bảng của tôi').map((slot) => slot.text)).toEqual(['bang', 'cua', 'toi'])
})
