// SPDX-License-Identifier: Apache-2.0
// How right the singer's spelling rules are (docs/spec/music/singer.md, How right the rules are).
import { describe, expect, it } from 'vitest'
import { misread } from './sing-spelling-measure'
import { DISPUTED } from './sing-spelling-reviewed'
import { SPELLED } from './sing-spelling-words'

/** words with a wrong sound; the counts may only fall */
const MOST: [lang: string, most: Record<string, number>][] = [
  ['fr', { seen: 0, unseen: 0, reviewed: 0, other: 0 }],
  ['pt', { seen: 1, unseen: 9, reviewed: 1, other: 13 }],
  ['es', { seen: 0, unseen: 0, reviewed: 0, other: 0 }],
  ['it', { seen: 1, unseen: 2, reviewed: 0 }],
  ['de', { seen: 1, unseen: 3, reviewed: 0 }],
]

describe('spelling rules', () => {
  it.each(MOST)('words in %s are read with no more errors than measured', (lang, most) => {
    const lists = Object.entries({ ...SPELLED[lang], ...DISPUTED[lang] })
    expect(lists.map(([part]) => part)).toEqual(Object.keys(most))
    for (const [part, list] of lists) {
      const { errors, count } = misread(list, lang)
      expect
        .soft(errors.length, `${part}, of ${count} words:\n${errors.join('\n')}`)
        .toBeLessThanOrEqual(most[part]!)
    }
  })
})
