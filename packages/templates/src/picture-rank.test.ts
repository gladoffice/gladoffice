// SPDX-License-Identifier: MIT
// Ranking pictures for a slot in a style (docs/spec/editors.md, Library pictures).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  choosePictures,
  pictureTier,
  rankPictures,
  type PictureEntry,
  type RankOptions,
  type RankSlot,
} from './picture-rank'

const entry = (name: string, extra: Partial<PictureEntry> = {}): PictureEntry => ({
  name,
  styles: [],
  aspect: 1.5,
  textSide: 'none',
  cutout: false,
  flags: [],
  thumb: false,
  ...extra,
})
const names = (list: (PictureEntry | { entry: PictureEntry } | null)[]) =>
  list.map((e) => (e && 'entry' in e ? e.entry.name : (e?.name ?? null)))

const own = entry('own.webp', { styles: ['art-deco'], subject: 'food/tea' })
const slot: RankSlot = { width: 600, height: 400, picture: own.name, own }
const options: RankOptions = {
  style: 'woodcut',
  seed: 'template-a',
  similar: ['linocut', 'engraving'],
  similarSubjects: (subject) => (subject === 'food/tea' ? ['food/coffee'] : []),
}

describe('ranking pictures for a slot', () => {
  it('tiers rank same subject and style first', () => {
    const pool = [
      entry('anything.webp', { styles: ['pop-art'] }),
      entry('same-style.webp', { styles: ['woodcut'], subject: 'nature/mountains' }),
      entry('similar-subject.webp', { styles: ['woodcut'], subject: 'food/coffee' }),
      entry('similar-style.webp', { styles: ['linocut'], subject: 'food/tea' }),
      entry('best.webp', { styles: ['woodcut'], subject: 'food/tea' }),
    ]
    expect(pool.map((e) => pictureTier(e, slot, options))).toEqual([5, 4, 3, 2, 1])
    expect(names(rankPictures(slot, pool, options))).toEqual([
      'best.webp',
      'similar-style.webp',
      'similar-subject.webp',
      'same-style.webp',
      'anything.webp',
    ])
    // the last tier: the slot's own picture, then similar styles, nearest first
    const rest = [
      entry('far.webp', { styles: ['pop-art'] }),
      entry('engraving.webp', { styles: ['engraving'] }),
      entry('linocut.webp', { styles: ['linocut'] }),
      own,
    ]
    expect(names(rankPictures(slot, rest, options))).toEqual([
      'own.webp',
      'linocut.webp',
      'engraving.webp',
      'far.webp',
    ])
  })

  it('aspect and text side lower a picture within its tier', () => {
    const pool = [
      entry('tall.webp', { styles: ['woodcut'], aspect: 0.5 }),
      entry('busy-left.webp', { styles: ['woodcut'], textSide: 'right' }),
      entry('fits.webp', { styles: ['woodcut'], textSide: 'left' }),
      entry('calm.webp', { styles: ['woodcut'], textSide: 'any' }),
      entry('other-style.webp', { styles: ['pop-art'], textSide: 'left' }),
    ]
    const ranked = names(rankPictures({ ...slot, text: 'left' }, pool, options))
    expect(ranked.slice(0, 2).sort()).toEqual(['calm.webp', 'fits.webp'])
    expect(ranked.slice(2, 4).sort()).toEqual(['busy-left.webp', 'tall.webp'])
    // a fitting picture of another style never passes one of the chosen style
    expect(ranked[4]).toBe('other-style.webp')
  })

  it('crop-square-tight pictures skip narrow slots', () => {
    const person = entry('p--person.webp', { styles: ['woodcut'], flags: ['crop-square-tight'] })
    expect(names(rankPictures({ ...slot, width: 400, height: 400 }, [person], options))).toEqual([])
    expect(names(rankPictures({ ...slot, width: 650, height: 400 }, [person], options))).toEqual([
      'p--person.webp',
    ])
  })

  it('cut-outs fill only cut-out slots', () => {
    const cut = entry('cut.webp', { styles: ['woodcut'], cutout: true })
    const photo = entry('photo.webp', { styles: ['woodcut'] })
    expect(names(rankPictures(slot, [cut, photo], options))).toEqual(['photo.webp'])
    const cutSlot = { ...slot, own: { ...own, cutout: true } }
    expect(names(rankPictures(cutSlot, [cut, photo], options))).toEqual(['cut.webp'])
  })

  it('ranking is deterministic for a seed', () => {
    const pool = Array.from({ length: 40 }, (_, i) => entry(`w${i}.webp`, { styles: ['woodcut'] }))
    const once = names(rankPictures(slot, pool, options))
    expect(names(rankPictures(slot, [...pool].reverse(), options))).toEqual(once)
    const other = names(rankPictures(slot, pool, { ...options, seed: 'template-b' }))
    expect(other).not.toEqual(once)
    expect([...other].sort()).toEqual([...once].sort())
  })
})

describe('choosing pictures for a template', () => {
  it('a picture is reused only when every candidate is taken', () => {
    const pool = [
      entry('w1.webp', { styles: ['woodcut'] }),
      entry('w2.webp', { styles: ['woodcut'] }),
      own,
    ]
    const slots: RankSlot[] = [
      { ...slot, width: 200, height: 133 },
      { ...slot, width: 900, height: 600 },
      { ...slot, width: 300, height: 200 },
      { ...slot, width: 300, height: 200 },
    ]
    const chosen = choosePictures(slots, pool, options)
    // largest first: the style's two, then the slots' own picture (the last tier)
    const first = chosen.slice(1).map((c) => c!.entry.name)
    expect(new Set(first).size).toBe(3)
    expect(chosen.slice(1).every((c) => !c!.reused)).toBe(true)
    // the smallest slot comes last: every candidate is taken, so it shows one again
    expect(chosen[0]!.reused).toBe(true)
    expect(first).toContain(chosen[0]!.entry.name)
  })

  it('a full-bleed slot takes the style scene first, then landscapes', () => {
    const pool = [
      entry('woodcut--still.webp', { styles: ['woodcut'], subject: 'home/still-life' }),
      entry('mountains.webp', { styles: ['woodcut'], subject: 'nature/mountains-water' }),
      entry('woodcut--scene.webp', { styles: ['woodcut'], subject: 'nature/countryside' }),
      entry('teapot.webp', { styles: ['woodcut'], subject: 'home/still-life' }),
    ]
    const bleed = { ...slot, own: { ...own, subject: 'home/still-life' }, fullBleed: true }
    expect(names(rankPictures(bleed, pool, options)).slice(0, 2)).toEqual([
      'woodcut--scene.webp',
      'mountains.webp',
    ])
    // an ordinary slot keeps to its own subject
    const plain = { ...bleed, fullBleed: false }
    expect(names(rankPictures(plain, pool, options))[0]).not.toBe('woodcut--scene.webp')
  })

  it("a full-bleed slot takes its style's scene from any picture site", () => {
    const pool = [
      entry('mountains.webp', { styles: ['woodcut'], subject: 'nature/mountains-water' }),
      entry('img2-woodcut--scene.webp', { styles: ['woodcut'], subject: 'nature/countryside' }),
      entry('img2-linocut--scene.webp', { styles: ['linocut'], subject: 'nature/countryside' }),
    ]
    const bleed = { ...slot, own: { ...own, subject: 'home/still-life' }, fullBleed: true }
    // whatever the seed, never only by chance
    for (let i = 0; i < 16; i++)
      expect(names(rankPictures(bleed, pool, { ...options, seed: `t${i}` }))[0]).toBe(
        'img2-woodcut--scene.webp',
      )
  })

  it('slots without a library picture keep their own', () => {
    const pool = [
      entry('w1.webp', { styles: ['woodcut'] }),
      entry('logo.webp', { styles: ['woodcut'] }),
    ]
    const chosen = choosePictures(
      [
        { width: 300, height: 200, picture: 'logo.webp' },
        { ...slot, picture: own.name },
      ],
      pool,
      options,
    )
    expect(names(chosen)).toEqual([null, 'w1.webp'])
  })
})

describe('the image library over the package index', () => {
  it('loads the shards of a style and fills a slot with a picture of it', async () => {
    const { pictureLibrary, picturesFor } = await import('./picture-library')
    const woodcut = await picturesFor(['woodcut'])
    expect(woodcut.get('b101-g6457-a.webp')?.styles).toContain('woodcut')
    const slot = { width: 600, height: 400, picture: 'b101-g6457-a.webp', styles: ['woodcut'] }
    const [chosen] = await pictureLibrary.choose([slot], 'ukiyo-e', { seed: 't' })
    expect(chosen).not.toBeNull()
    const ukiyo = await picturesFor(['ukiyo-e'])
    expect(ukiyo.get(chosen!.name)?.styles).toContain('ukiyo-e')
    expect(await pictureLibrary.choose([slot], 'ukiyo-e', { seed: 't' })).toEqual([chosen])
    const list = await pictureLibrary.candidates(slot, 'ukiyo-e', { seed: 't', n: 12 })
    expect(list).toHaveLength(12)
    expect(new Set(list.map((c) => c.name)).size).toBe(12)
    expect(list.map((c) => c.name)).not.toContain(slot.picture)
  })
})

describe('subjects in the package index', () => {
  it('similar subjects come from the index: the other subjects of the group', async () => {
    // read, not imported: the type check runs without the template data
    const index: { subjects: string[]; similar: number[][] } = JSON.parse(
      readFileSync(join(import.meta.dirname, 'library/index.json'), 'utf8'),
    )
    const at = index.subjects.indexOf('food/drinks')
    expect(at).toBeGreaterThanOrEqual(0)
    const similar = index.similar[at]!.map((i) => index.subjects[i])
    expect(similar.length).toBeGreaterThan(0)
    expect(similar.every((id) => id!.startsWith('food/') && id !== 'food/drinks')).toBe(true)
  })
})

describe('every picture in the package index, Suggested unchanged', () => {
  it('Replace picture Suggested still excludes non-subject kinds', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const read = (file: string) =>
      JSON.parse(readFileSync(join(__dirname, 'library', file), 'utf8')) as unknown
    const index = read('index.json') as { styles: string[]; extra: string[]; kinds: string[] }
    const extra = index.extra.flatMap(
      (file) =>
        read(`${file}.json`) as [string, number[], number, number, number, number, number][],
    )
    const hidden = new Set(extra.map((row) => row[0]))
    // a texture a style's templates use: in the index, never in that style's Suggested list
    const texture = extra.find((row) => index.kinds[row[6]] === 'texture' && row[1].length)!
    expect(texture).toBeDefined()
    const style = index.styles[texture[1][0]!]!
    const { pictureLibrary, picturesFor } = await import('./picture-library')
    const shards = await picturesFor([style])
    expect(shards.has(texture[0])).toBe(false)
    expect([...shards.keys()].filter((name) => hidden.has(name))).toEqual([])
    const own = [...shards.values()].find((entry) => entry.styles.includes(style))!
    const slot = { width: 600, height: 400, picture: own.name, styles: [style] }
    const list = await pictureLibrary.candidates(slot, style, { seed: 't', n: 500 })
    expect(list.length).toBeGreaterThan(0)
    expect(list.filter((choice) => hidden.has(choice.name))).toEqual([])
    const chosen = await pictureLibrary.choose([slot], style, { seed: 't' })
    expect(chosen.filter((choice) => choice && hidden.has(choice.name))).toEqual([])
  })
})
