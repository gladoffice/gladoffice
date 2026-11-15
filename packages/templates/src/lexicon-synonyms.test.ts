// SPDX-License-Identifier: MIT
// The synonym groups of the search lexicon (docs/spec/template-semantics.md, Search in every
// language; owner decision, 2026-11-10): a word of a group, in any language, stands for the
// group's concepts, so it finds what the other words find.
import { describe, expect, it } from 'vitest'
import { queryExpansion } from '@gladoffice/artboard/search/expand'
import { TEST_SEARCH } from './test-catalog'

// every language's shards merged, as the corpus tests search in all languages at once
const expansion = queryExpansion(TEST_SEARCH.lexicon)
/** what the query's first position searches for: the typed text and the concepts it stands for */
const alts = (query: string) => expansion.slots(query)[0]!.alts

describe('synonym groups in the lexicon', () => {
  it('English words reach the concept the others share: "humor" finds "funny"', () => {
    for (const word of [
      'humor',
      'humour',
      'humorous',
      'hilarious',
      'comedic',
      'amusing',
      'meme',
      'memes',
      'meme image',
    ])
      expect(alts(word), word).toContain('funny')
    for (const [word, concept] of [
      ['adorable', 'cute'],
      ['lovable', 'cute'],
      ['graceful', 'elegant'],
      ['lavish', 'luxury'],
      ['old money', 'quiet luxury'],
      ['upscale', 'premium'],
      ['tranquil', 'calm'],
      ['laid-back', 'relaxed'],
      ['sci-fi', 'science fiction'],
      ['fifties', '1950s'],
      ['hand painted', 'hand-drawn'],
      ['lineart', 'line art'],
      ['glitchy', 'glitch'],
      ['grayscale', 'black and white'],
      ['xmas', 'christmas'],
      ['cny', 'chinese new year'],
      ['tech', 'technology'],
      // groups with no tag concept have a hub of their own
      ['goofy', 'silly'],
      ['rebellious', 'edgy'],
      ['soothing', 'healing'],
      ['trendy', 'chic'],
      ['gloomy', 'sombre'],
    ] as const)
      expect(alts(word), `${word} → ${concept}`).toContain(concept)
  })

  it('a word that names a concept reaches the other concepts of its group', () => {
    // the tags a template can carry: each finds the templates that carry the others
    expect(alts('funny')).toEqual(expect.arrayContaining(['humorous', 'meme']))
    expect(alts('humorous')).toEqual(expect.arrayContaining(['funny', 'meme']))
    expect(alts('minimal')).toEqual(expect.arrayContaining(['minimalist', 'clean']))
    expect(alts('calm')).toEqual(expect.arrayContaining(['peaceful', 'serene', 'quiet']))
    expect(alts('serene')).toContain('calm')
    expect(alts('cute')).toContain('kawaii')
  })

  it('Chinese words of a group reach its concepts, also those only another word named', () => {
    // the Chinese for humor was only a word for humor, humour and humorous, not for funny
    for (const word of ['搞笑', '幽默', '好笑', '爆笑', '诙谐', '梗', '梗图'])
      expect(alts(word), word).toContain('funny')
    for (const word of ['老钱风', '老钱', '静奢风', '静奢', '低调奢华'])
      expect(alts(word), word).toContain('quiet luxury')
    for (const word of ['萌', '萌系', '软萌', '呆萌', '卡哇伊'])
      expect(alts(word), word).toContain('cute')
    for (const word of ['沙雕', '搞怪', '憨憨']) expect(alts(word), word).toContain('silly')
  })

  it('a word of another language reaches the group too', () => {
    for (const [word, concept] of [
      ['lustig', 'funny'],
      ['drôle', 'funny'],
      ['面白い', 'funny'],
      ['смешной', 'funny'],
      ['niedlich', 'cute'],
      ['années 50', '1950s'],
    ] as const)
      expect(alts(word), `${word} → ${concept}`).toContain(concept)
  })

  it('words that are no synonyms of a group stay out of it', () => {
    // owner review, 2026-11-10: "adult" reads as 18+, "country" is a nation and a music genre,
    // "cold" is no cool colour, "cyber" is also cybersecurity, "oils" are not paint,
    // a restaurant or a company is not food or business, graphite is also a colour
    for (const [word, concept] of [
      ['adult', 'mature'],
      ['country', 'rustic'],
      ['dim', 'dark'],
      ['cold', 'cool tones'],
      ['cyber', 'cyberpunk'],
      ['oils', 'oil painting'],
      ['restaurant', 'food'],
      ['company', 'business'],
      ['commercial', 'business'],
      ['graphite', 'pencil drawing'],
      ['ott', 'exaggerated'],
      ['erwachsen', 'mature'],
      ['adulto', 'mature'],
      ['成人', 'mature'],
    ] as const)
      expect(alts(word), `${word} ↛ ${concept}`).not.toContain(concept)
    // the slang "cool" has no group: its words are not the catalogue's "cool tones"
    expect(alts('rad')).not.toContain('cool')
    expect(alts('酷')).not.toContain('cool')
    // the real synonyms of the same groups stay
    expect(alts('grown-up')).toContain('mature')
    expect(alts('countryside')).toContain('rustic')
    expect(alts('cold colors')).toContain('cool tones')
  })
})
