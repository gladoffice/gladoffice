// SPDX-License-Identifier: Apache-2.0
// The sound effects library's manifest and search (docs/spec/libraries.md, 4).
import { describe, expect, it } from 'vitest'
import { SFX, SFX_CATEGORIES, type SfxCategory, type SfxId } from './ids'
import { searchSfx, type SfxNames } from './search'

const english: SfxNames = {
  sounds: Object.fromEntries(SFX.map((s) => [s.id, s.label])) as Record<SfxId, string>,
  categories: {
    interface: 'Interface',
    transitions: 'Transitions',
    nature: 'Nature',
    objects: 'Objects',
    people: 'People',
    music: 'Music',
    cartoon: 'Cartoon',
  },
}

describe('the sound effects library', () => {
  it('every sound has one known category and tags', () => {
    expect(SFX_CATEGORIES).toEqual([
      'interface',
      'transitions',
      'nature',
      'objects',
      'people',
      'music',
      'cartoon',
    ])
    for (const sound of SFX) {
      expect(SFX_CATEGORIES, sound.id).toContain(sound.category)
      expect(sound.tags.length, sound.id).toBeGreaterThan(0)
    }
    const of = (category: SfxCategory) =>
      SFX.filter((s) => s.category === category)
        .map((s) => s.id)
        .sort()
    expect(of('interface')).toEqual(['click', 'coin', 'pop', 'sparkle', 'success'])
    expect(of('transitions')).toEqual(['arrow', 'page-turn', 'push', 'whoosh'])
    expect(of('nature')).toEqual(['breeze', 'wind'])
    expect(of('objects')).toEqual(['camera', 'cash-register', 'hammer', 'typewriter'])
    expect(of('people')).toEqual(['applause'])
    expect(of('music')).toEqual(['chime', 'drum-roll'])
    expect(of('cartoon')).toEqual(['boing', 'laser', 'record-scratch', 'thud'])
  })

  it('search matches names, categories and tags and ranks names first', () => {
    // no words: every sound, by its name in the interface language
    const all = searchSfx('', english, 'en')
    expect(all).toHaveLength(SFX.length)
    expect(all.slice(0, 3)).toEqual(['applause', 'arrow', 'boing'])
    // a name, at the start of a word
    expect(searchSfx('cash', english, 'en')).toEqual(['cash-register'])
    expect(searchSfx('ash', english, 'en')).toEqual([])
    // a category's name in the interface language or English
    expect(searchSfx('nature', english, 'en')).toEqual(['breeze', 'wind'])
    // a tag
    expect(searchSfx('vinyl', english, 'en')).toEqual(['record-scratch'])
    // every word must match
    expect(searchSfx('money shop', english, 'en')).toEqual(['cash-register'])
    // a name ranks before a category, a category before a tag: "push" is Push's name and
    // a word of none other; "transition" is a category's name and a tag of whoosh and push
    expect(searchSfx('push', english, 'en')).toEqual(['push'])
    expect(searchSfx('ding', english, 'en')).toEqual(['chime', 'success'])
    const german: SfxNames = {
      sounds: { ...english.sounds, wind: 'Wind', breeze: 'Brise', chime: 'Glockenspiel' },
      categories: { ...english.categories, nature: 'Natur', music: 'Musik' },
    }
    expect(searchSfx('natur', german, 'de')).toEqual(['breeze', 'wind'])
    // ties in the order of the names in the interface language: Drum roll, Glockenspiel
    expect(searchSfx('musik', german, 'de')).toEqual(['drum-roll', 'chime'])
    // a word in a script without spaces matches anywhere
    const chinese: SfxNames = {
      sounds: { ...english.sounds, applause: '掌声', click: '点击声' },
      categories: { ...english.categories, people: '人物' },
    }
    expect(searchSfx('声', chinese, 'zh')).toEqual(
      ['applause', 'click'].sort((a, b) =>
        new Intl.Collator('zh').compare(chinese.sounds[a as SfxId], chinese.sounds[b as SfxId]),
      ),
    )
    expect(searchSfx('人', chinese, 'zh')).toEqual(['applause'])
  })

  it('a name ranks before a category and a category before a tag', () => {
    const names: SfxNames = {
      ...english,
      sounds: { ...english.sounds, whoosh: 'Transition swoosh' },
    }
    // whoosh by its name; arrow, page-turn and push by their category; none by a tag only
    expect(searchSfx('transition', names, 'en')).toEqual(['whoosh', 'arrow', 'page-turn', 'push'])
  })
})
