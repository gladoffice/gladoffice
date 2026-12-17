// SPDX-License-Identifier: Apache-2.0
// The one expander over the template files' lexicon shards (docs/spec/libraries.md, 9,
// Search in any language; IMAGES.md §12, Searching).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expandQuery } from './lexicon'

const lexiconDir = join(__dirname, '..', 'lexicon')
const readLexicon = (name: string): unknown =>
  JSON.parse(readFileSync(join(lexiconDir, `${name}.json`), 'utf8'))

describe('the template lexicon', () => {
  it('every library tag the lexicon lists is a concept with terms in every language', () => {
    const listed = readLexicon('sources/library-concepts') as string[]
    const concepts = new Set(readLexicon('concepts') as string[])
    const languages = readdirSync(lexiconDir)
      .filter((file) => file.endsWith('.json') && !['concepts', 'en'].includes(file.slice(0, -5)))
      .map((file) => file.slice(0, -5))
    expect(listed.length).toBeGreaterThan(1000)
    expect(languages).toHaveLength(25)
    // regenerating concepts.json (scripts/lexicon-concepts.mjs, libraryTags) keeps every listed tag
    expect(listed.filter((tag) => !concepts.has(tag))).toEqual([])
    for (const language of languages) {
      const table = readLexicon(language) as Record<string, string[]>
      expect(
        listed.filter((tag) => !table[tag]?.length),
        language,
      ).toEqual([])
    }
  })

  it('the generated shards keep every library tag, whatever the catalogue says', () => {
    // a concept no template or picture keyword names only costs bytes, unless a library item carries it
    const listed = readLexicon('sources/library-concepts') as string[]
    const counts = JSON.parse(
      readFileSync(join(lexiconDir, '..', 'src', 'lexicon-shards.json'), 'utf8'),
    ) as Record<string, number>
    const kept = new Set<string>()
    for (const [language, count] of Object.entries(counts))
      for (let n = 0; n < count; n++) {
        const shard = join(lexiconDir, '..', 'src', 'search', `lexicon.${language}.${n}.json`)
        for (const concept of Object.keys(JSON.parse(readFileSync(shard, 'utf8'))))
          kept.add(concept)
      }
    expect(listed.filter((tag) => !kept.has(tag))).toEqual([])
  })

  it('the first term of a library tag in two languages expands to the tag', async () => {
    // every 97th tag of the libraries: a Chinese and a Japanese word, with an English interface
    // (a word with Latin letters would load the shards of every Latin-script language)
    const listed = readLexicon('sources/library-concepts') as string[]
    for (const language of ['zh', 'ja']) {
      const table = readLexicon(language) as Record<string, string[]>
      for (const tag of listed.filter((_, at) => at % 97 === 0)) {
        const [position] = await expandQuery(table[tag]![0]!, 'en')
        expect(position!.concepts, `${language}: ${tag}`).toContain(tag)
      }
    }
  }, 60_000)

  it('the lexicon expands a Chinese word to its English concepts whatever the interface language', async () => {
    for (const lang of ['fr', 'de', 'en']) {
      const [cat, ...rest] = await expandQuery('猫', lang)
      expect(rest).toEqual([])
      expect(cat!.concepts).toContain('cat')
    }
  })

  // review of 2026-12-17: each of these found nothing in the libraries, where every word alone did
  it.each([
    ['ja', '雨の音', ['rain', 'sound']],
    ['ja', '黒い猫', ['black', 'cat']],
    ['ja', '猫の絵', ['cat', 'drawing']],
    ['zh', '雨声', ['rain', 'voice']],
    ['zh', '下雨的声音', ['rain', 'sound']],
    ['th', 'เสียงฝน', ['sound', 'rain']],
    ['hi', 'बारिश की आवाज़', ['rain', 'sound']],
    ['he', 'קול של גשם', ['voice', 'rain']],
    ['ar', 'صوت المطر', ['sound', 'rain']],
    ['ru', 'звук дождя', ['sound', 'rain']],
    ['fr', 'bruit de la pluie', ['grainy', 'rain']],
  ])('%s: every position of "%s" stands for a concept', async (lang, query, concepts) => {
    // in its own interface and in English; French only in its own ("de" is no English stop word)
    for (const interfaceLang of lang === 'fr' ? [lang] : [lang, 'en']) {
      const positions = await expandQuery(query, interfaceLang)
      expect(
        positions.map((position) => position.concepts),
        `${query} (${interfaceLang})`,
      ).toEqual(concepts.map((concept) => expect.arrayContaining([concept])))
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
