// SPDX-License-Identifier: Apache-2.0
// The one expander over the template files' lexicon shards (docs/spec/libraries.md, 9,
// Search in any language; IMAGES.md §12, Searching).
import { describe, expect, it } from 'vitest'
import { expandQuery } from './lexicon'

describe('the template lexicon', () => {
  it('the lexicon expands a Chinese word to its English concepts whatever the interface language', async () => {
    for (const lang of ['fr', 'de', 'en']) {
      const [cat, ...rest] = await expandQuery('猫', lang)
      expect(rest).toEqual([])
      expect(cat!.concepts).toContain('cat')
    }
  })

  it("the words the libraries' tests stand in for expand to the concepts those tests use", async () => {
    // the libraries below templates use these words with these concepts in their tests
    const words: [string, string][] = [
      ['钢琴', 'piano'],
      ['椅子', 'chair'],
      ['马克杯', 'mug'],
      ['掌声', 'applause'],
      ['雨', 'rain'],
      ['狗', 'dog'],
      ['musique', 'music'],
    ]
    for (const [word, concept] of words) {
      const positions = await expandQuery(word, 'fr')
      expect(positions, word).toHaveLength(1)
      expect(positions[0]!.concepts, word).toContain(concept)
    }
  })
})
