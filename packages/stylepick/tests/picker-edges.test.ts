// SPDX-License-Identifier: Apache-2.0
// Edge cases the picker review listed (reviews/claude/stylepick-picker-review.md, minors).
import { describe, expect, it } from 'vitest'
import { browse, browsePath, searchPath } from '../src/picker'
import { packBrowse, packSearch, unpackBrowse } from '../src/picker/pack'
import { staticFiles } from '../tools/engine/build-static'
import { browseData, searchData } from '../tools/picker/data'

const data = browseData('en')
const p = browse(packBrowse(data))

describe('picker edges', () => {
  it('packs and unpacks to the same data, and refuses temperaments it cannot encode', () => {
    expect(unpackBrowse(packBrowse(data))).toEqual(data)
    const bad = structuredClone(data)
    bad.styles[0]!.facets.temperament.era = 0.5
    expect(() => packBrowse(bad)).toThrow(/temperament/)
  })

  it('the browse file keeps the picture names of a style on another picture site', () => {
    const moved = structuredClone(data)
    const [plain, other, none] = moved.styles.filter((s) => s.pictures.length === 2)
    other!.pictures = [`img2-${other!.id}--still`, `img2-${other!.id}--scene`]
    none!.pictures = []
    const file = packBrowse(moved)
    const row = (id: string) => file.styles.find((s) => s[0] === id)!
    // the plain img0 names stay one digit; the others are listed
    expect(row(plain!.id)).toHaveLength(9)
    expect(row(other!.id)[9]).toBe(other!.pictures.join(','))
    expect(row(none!.id)).toHaveLength(9)
    expect(unpackBrowse(file)).toEqual(moved)
  })

  it("the picture duel shows each style's own still picture", () => {
    const moved = structuredClone(data)
    for (const s of moved.styles) s.pictures = s.pictures.map((name) => `img2-${name}`)
    const q = browse(packBrowse(moved))
    const s = q.startSession(5)
    const stills = new Set(moved.styles.map((st) => st.pictures[0]))
    while (!s.done()) {
      const { a, b } = s.round()
      expect(stills.has(a) && stills.has(b), `${a} ${b}`).toBe(true)
      expect(a).toMatch(/^img2-.+--still$/)
      s.choose('a')
    }
  })

  it('recommends from the kind when the use is unknown, and survives odd kinds and counts', () => {
    expect(p.recommend({ docKind: 'deck', use: 'no-such-use', n: 12 })).toEqual(
      p.recommend({ docKind: 'deck', n: 12 }),
    )
    expect(p.recommend({ docKind: 'constructor', n: 12 })).toHaveLength(12)
    expect(p.recommend({ docKind: 'deck', n: Number.NaN })).toHaveLength(12)
  })

  it('offers only options that exist', () => {
    const unknown = p.optionsFor('colour', {
      id: 'no-such-style',
      items: { colour: 'no-such-colour' },
    })
    expect(unknown).not.toContain('from-style:no-such-style')
    expect(unknown).not.toContain('no-such-colour')
  })

  it('keeps the duel well-behaved at its edges', () => {
    const s = p.startSession(3)
    const { choose, round, result } = s
    choose('a')
    expect(result(-1)).toEqual([])
    // the duel shows pictures, so a style still waiting for its pictures is not in it
    expect(result(1e6).length).toBe(p.listStyles().filter((st) => st.pictures.length).length)
    while (!s.done()) {
      round()
      choose('b')
    }
    expect(() => round()).toThrow(/done/)
  })

  it('writes the files at the paths the entry names, within budget', () => {
    const files = staticFiles()
    for (const lang of ['en', 'ru', 'zh-TW']) {
      expect(JSON.parse(files.get(browsePath(lang))!)).toEqual(packBrowse(browseData(lang)))
      expect(JSON.parse(files.get(searchPath(lang))!)).toEqual(packSearch(searchData(lang)))
    }
  })
})

describe('picker data does not depend on the build machine', () => {
  it('reads region names from the committed file, not the host ICU', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    expect(
      readFileSync(join(import.meta.dirname, '../tools/picker/data.ts'), 'utf8'),
    ).not.toContain('Intl.')
    const names = JSON.parse(
      readFileSync(join(import.meta.dirname, '../data/region-names.json'), 'utf8'),
    )
    const ids = Object.keys(
      JSON.parse(readFileSync(join(import.meta.dirname, '../data/regions.json'), 'utf8')).regions,
    )
    for (const lang of ['en', 'fr', 'zh-TW', 'he'])
      expect(Object.keys(names[lang]).sort()).toEqual(ids.sort())
  })
})
