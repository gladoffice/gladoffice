// SPDX-License-Identifier: Apache-2.0
// How right the singer's spelling rules are (docs/spec/music/singer.md, How right the rules are).
import { describe, expect, it } from 'vitest'
import { misread } from './sing-spelling-measure'
import { SPELLED } from './sing-spelling-words'

/** words with a wrong sound; the counts may only fall */
const MOST = [
  ['fr', { seen: 0, unseen: 0 }],
  ['pt', { seen: 0, unseen: 8 }],
  ['es', { seen: 0, unseen: 0 }],
  ['it', { seen: 1, unseen: 2 }],
  ['de', { seen: 1, unseen: 3 }],
] as const

describe('spelling rules', () => {
  it.each(MOST)('words in %s are read with no more errors than measured', (lang, most) => {
    for (const part of ['seen', 'unseen'] as const) {
      const { errors, count } = misread(SPELLED[lang]![part], lang)
      expect(count).toBeGreaterThanOrEqual(75)
      expect
        .soft(errors.length, `${part}, of ${count} words:\n${errors.join('\n')}`)
        .toBeLessThanOrEqual(most[part])
    }
  })
})
