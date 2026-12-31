// SPDX-License-Identifier: Apache-2.0
// The sound effects library's manifest and search (docs/spec/libraries.md, 4), and the SFX1
// sounds in it (docs/spec/sound-effects.md, SFX1).
import { describe, expect, it } from 'vitest'
import { provideSearchLexicon, queryPositions } from '@gladoffice/platform/search-lexicon'
import type { SfxId } from './ids'
import { SFX, SFX_CATEGORIES, type SfxCategory } from './list'
import { renderSfx } from './index'
import { searchSfx as searchAll, sfxBrowseOrder, type SfxNames } from './search'
import { soundUses } from '../../../../tools/library-usage.mjs'
import { SFX1 } from './sfx1/ids'
import { loopSeam } from './sfx1/measure'
import { SFX1_MODULES } from './sfx1/recipes'
import { renderSfx1 } from './sfx1/render'

const english: SfxNames = {
  sounds: Object.fromEntries(SFX.map((s) => [s.id, s.label])) as Record<SfxId, string>,
  categories: Object.fromEntries(SFX_CATEGORIES.map((c) => [c, c])) as SfxNames['categories'],
}

/** the first 101 sounds: the searches below are told by them, whatever the library adds */
const OLD = SFX.slice(0, 101)
const old = new Set(OLD.map((s) => s.id))
const searchSfx = (...args: Parameters<typeof searchAll>) =>
  searchAll(...args).filter((id) => old.has(id))

/** a category's sounds in the order of their names in `lang` */
const inCategory = (category: SfxCategory, names: SfxNames, lang: string) =>
  OLD.filter((s) => s.category === category)
    .map((s) => s.id)
    .sort((a, b) => new Intl.Collator(lang).compare(names.sounds[a], names.sounds[b]))

/** the first 22 sounds (the SFX1 ones follow them) */
const FIRST = SFX.slice(0, 22)

describe('the sound effects library', () => {
  it('every sound has one known category and tags', () => {
    // the ids are an address's and a document's search: none ever goes
    expect(SFX_CATEGORIES).toEqual(
      expect.arrayContaining(
        'interface transitions nature objects people music cartoon'.split(' '),
      ),
    )
    expect(SFX_CATEGORIES.at(-1)).toBe('ambience')
    for (const sound of SFX) {
      expect(SFX_CATEGORIES, sound.id).toContain(sound.category)
      expect(sound.tags.length, sound.id).toBeGreaterThan(0)
    }
    const of = (category: SfxCategory, list: readonly (typeof SFX)[number][] = FIRST) =>
      list
        .filter((s) => s.category === category)
        .map((s) => s.id)
        .sort()
    expect(of('interface')).toEqual(['click', 'coin', 'pop', 'sparkle', 'success'])
    expect(of('transitions')).toEqual(['arrow', 'page-turn', 'push', 'whoosh'])
    expect(of('nature')).toEqual(['breeze', 'wind'])
    expect(of('objects')).toEqual(['camera', 'hammer', 'typewriter'])
    expect(of('machines')).toEqual(['cash-register'])
    expect(of('people')).toEqual(['applause'])
    expect(of('music')).toEqual(['chime', 'drum-roll'])
    expect(of('cartoon')).toEqual(['boing', 'record-scratch', 'thud'])
    expect(of('science-fiction')).toEqual(['laser'])
    expect(of('ambience')).toEqual([])
    expect(of('ambience', OLD)).toEqual([
      'cafe-loop',
      'city-loop',
      'crowd-loop',
      'office-loop',
      'room-tone-loop',
    ])
    const counts = Object.fromEntries(SFX1.map((s) => [s.category, of(s.category, SFX1).length]))
    expect(counts).toEqual({
      interface: 17,
      transitions: 13,
      nature: 8,
      animals: 3,
      people: 2,
      home: 4,
      kitchen: 2,
      objects: 11,
      machines: 1,
      music: 8,
      cartoon: 5,
      ambience: 5,
    })
  })

  it('an empty search lists the sounds by category, most used, shortest and newest', () => {
    const order = sfxBrowseOrder({})
    expect(order).toHaveLength(SFX.length)
    const info = (id: SfxId) => SFX.find((s) => s.id === id)!
    const row = (id: SfxId) => SFX.findIndex((s) => s.id === id)
    // one category after another, in the rail's order
    const categories = order.map((id) => SFX_CATEGORIES.indexOf(info(id).category))
    expect(categories).toEqual([...categories].sort((a, b) => a - b))
    // within a category: the shorter first, a tie the later row first
    for (let i = 1; i < order.length; i++) {
      const [a, b] = [info(order[i - 1]!), info(order[i]!)]
      if (a.category !== b.category) continue
      expect(a.seconds, `${a.id} before ${b.id}`).toBeLessThanOrEqual(b.seconds)
      if (a.seconds === b.seconds) expect(row(a.id)).toBeGreaterThan(row(b.id))
    }
    expect(order[0]).toBe(
      SFX.filter((s) => s.category === 'interface').sort((a, b) => a.seconds - b.seconds)[0]!.id,
    )
    // the ambience loops are long: they end the list
    expect(info(order.at(-1)!).category).toBe('ambience')
    // the uses come before the length
    const used = sfxBrowseOrder({ success: 2, coin: 1 })
    expect(used.slice(0, 2)).toEqual(['success', 'coin'])
  })

  it('a template that uses a sound moves it up', () => {
    const longest = SFX.filter((s) => s.category === 'interface').sort(
      (a, b) => b.seconds - a.seconds,
    )[0]!.id
    const before = sfxBrowseOrder(Object.fromEntries(soundUses([])))
    expect(before.indexOf(longest)).toBeGreaterThan(0)
    const template = { pages: [{ elements: [], transitionSound: longest }] }
    expect(sfxBrowseOrder(Object.fromEntries(soundUses([template])))[0]).toBe(longest)
  })

  it('search matches names, categories and tags and ranks names first', () => {
    // no words: every sound, in the browse order (libraries.md, 8)
    const all = searchAll('', english, 'en')
    expect(all).toHaveLength(SFX.length)
    expect(all).toEqual(sfxBrowseOrder())
    // a name, at the start of a word (then Coins by its tag "cash")
    expect(searchSfx('cash', english, 'en')).toEqual(['cash-register', 'coins'])
    expect(searchSfx('ash', english, 'en')).toEqual([])
    // a category's name in the interface language or English
    expect(searchSfx('nature', english, 'en')).toEqual(inCategory('nature', english, 'en'))
    expect(searchSfx('nature', english, 'en')).toContain('breeze')
    // a tag
    expect(searchSfx('vinyl', english, 'en')).toEqual(['record-scratch'])
    // every word must match
    expect(searchSfx('money shop', english, 'en')).toEqual(['cash-register'])
    // a name ranks before a category, a category before a tag: "push" is Push's name and
    // a word of none other; "transition" is a category's name and a tag of whoosh and push
    expect(searchSfx('push', english, 'en')).toEqual(['push'])
    expect(searchSfx('ding', english, 'en')).toEqual([
      'chime',
      'desk-bell',
      'doorbell',
      'notification',
      'success',
    ])
    const german: SfxNames = {
      sounds: { ...english.sounds, wind: 'Wind', breeze: 'Brise', chime: 'Glockenspiel' },
      categories: { ...english.categories, nature: 'Natur', music: 'Musik' },
    }
    expect(searchSfx('natur', german, 'de')).toEqual(inCategory('nature', german, 'de'))
    // ties in the order of the names in the interface language: Drum roll, …, Glockenspiel
    const music = searchSfx('musik', german, 'de')
    expect(music).toEqual(inCategory('music', german, 'de'))
    expect(music.indexOf('drum-roll')).toBeLessThan(music.indexOf('chime'))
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
    expect(searchSfx('人', chinese, 'zh')).toEqual(['applause', 'footsteps', 'heartbeat'])
  })

  it('with a French interface the sound library finds sounds for a Chinese word', async () => {
    // the template lexicon's concepts for the two words (music-core does not reach templates)
    const lexicon: Record<string, string[]> = { 掌声: ['applause'], 雨: ['rain'] }
    provideSearchLexicon(async () => ({
      expandQuery: async (query: string) => [{ concepts: [query, ...(lexicon[query] ?? [])] }],
    }))
    const french: SfxNames = {
      sounds: { ...english.sounds, applause: 'Applaudissements', 'rain-loop': 'Pluie' },
      categories: { ...english.categories, people: 'Personnes' },
    }
    expect(searchSfx('掌声', french, 'fr')).toEqual([])
    const found = searchSfx('掌声', french, 'fr', await queryPositions('掌声', 'fr'))
    expect(found[0]).toBe('applause')
    expect(searchSfx('雨', french, 'fr', await queryPositions('雨', 'fr'))).toContain('rain-loop')
  })

  it("a cross-language hit comes after the hits of the query's own words", () => {
    expect(searchSfx('cash', english, 'en', [['cash', 'applause']])).toEqual([
      'cash-register',
      'coins',
      'applause',
    ])
    // no positions, or no words: as before
    expect(searchSfx('cash', english, 'en', [])).toEqual(['cash-register', 'coins'])
    expect(searchAll('', english, 'en', [['applause']])).toEqual(sfxBrowseOrder())
  })

  it('a name ranks before a category and a category before a tag', () => {
    const names: SfxNames = {
      ...english,
      sounds: { ...english.sounds, whoosh: 'Transition swoosh' },
    }
    // whoosh by its name; the other transitions (arrow, page-turn, push and SFX1's) by
    // their category, in the order of their names; none by a tag only
    const byName = new Intl.Collator('en')
    const others = OLD.filter((s) => s.category === 'transitions' && s.id !== 'whoosh')
      .sort((a, b) => byName.compare(a.label, b.label))
      .map((s) => s.id)
    expect(others.slice(0, 2)).toEqual(['arrow', 'whoosh-deep'])
    expect(searchSfx('transition', names, 'en')).toEqual(['whoosh', ...others])
  })
})

describe('the SFX1 sounds', { timeout: 300_000 }, () => {
  it("every SFX1 module's info is its row of the list", () => {
    expect(SFX1).toHaveLength(79)
    expect(OLD.slice(22)).toEqual(SFX1)
    expect(Object.keys(SFX1_MODULES).sort()).toEqual(SFX1.map((s) => s.id).sort())
    for (const row of SFX1) expect(SFX1_MODULES[row.id].info, row.id).toEqual(row)
  })

  it('every SFX1 sound renders through renderSfx with its length and a category of the library', () => {
    const rate = 22_050
    for (const row of SFX1) {
      expect(SFX_CATEGORIES, row.id).toContain(row.category)
      const x = renderSfx(row.id, rate, { cache: false })
      expect(x.length, row.id).toBe(Math.round(row.seconds * rate))
      // the product renders exactly as the package's renderSfx1 did
      const kit = renderSfx1(SFX1_MODULES[row.id], rate)
      expect(
        x.every((v, i) => v === kit[i]),
        row.id,
      ).toBe(true)
    }
  })

  it('the loops are the twelve -loop sounds', () => {
    const loops = OLD.filter((s) => s.loop).map((s) => s.id)
    expect(loops).toHaveLength(12)
    expect(loops).toEqual(OLD.map((s) => s.id).filter((id) => id.endsWith('-loop')))
    for (const row of SFX1) expect(row.seconds, row.id).toBeLessThanOrEqual(row.loop ? 10 : 3.5)
    for (const row of SFX1) if (row.loop) expect(row.seconds, row.id).toBeGreaterThanOrEqual(4)
  })

  it('every loop is seamless and keeps its level across the join', () => {
    for (const row of SFX1.filter((s) => s.loop)) {
      const seam = loopSeam(renderSfx(row.id, 44_100, { cache: false }), 44_100)
      expect(seam.ratio, row.id).toBeLessThan(1.5)
      expect(seam.levelDb, row.id).toBeLessThanOrEqual(6)
      expect(seam.brightDb, row.id).toBeLessThanOrEqual(6)
      expect(seam.endsDb, row.id).toBeLessThanOrEqual(12)
    }
  })
})
