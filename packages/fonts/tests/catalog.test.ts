// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import { FONT_CATALOG, fontRankReady, loadFontRank, searchFonts } from '../src/catalog'

const popularity = (query: string) =>
  FONT_CATALOG.filter((font) => font.f.toLowerCase().includes(query)).map((font) => font.f)

// docs/spec/fonts.md (the picker's search; quality.md, Budgets: the order's code loads on use)
describe('the names-first code loads with the first search', () => {
  it('until it is in, the popularity order alone; once in, names first', async () => {
    // by popularity "Noto Sans JP" comes before "Noto Sans", which the query names
    expect(fontRankReady()).toBe(false)
    expect(popularity('noto sans')[0]).not.toBe('Noto Sans')
    expect(searchFonts('noto sans', 'all').map((f) => f.f)).toEqual(popularity('noto sans'))
    expect(await loadFontRank()).toBe(true)
    expect(fontRankReady()).toBe(true)
    expect(searchFonts('noto sans', 'all')[0]!.f).toBe('Noto Sans')
    // a picker that has not seen it in yet asks for the popularity order alone
    expect(searchFonts('noto sans', 'all', { namesFirst: false }).map((f) => f.f)).toEqual(
      popularity('noto sans'),
    )
  })
})

// docs/spec/fonts.md (the picker's search); libraries.md, 10, Search order
describe('searchFonts', () => {
  beforeAll(() => loadFontRank())
  const families = (query: string, limit?: number) =>
    searchFonts(query, 'all', limit ? { limit } : {}).map((font) => font.f)

  it('the family the query names comes first', () => {
    // "Lora" is less popular than other families holding "lora" (Lora, ... "Flora")
    const lora = families('lora')
    expect(lora[0]).toBe('Lora')
    // a family whose name starts with the query before one holding it inside a word
    const sans = families('noto sans')
    expect(sans[0]).toBe('Noto Sans')
    const inter = families('inter')
    expect(inter[0]).toBe('Inter')
    // the names that start with "inter" as a word before any other
    const tight = inter.indexOf('Inter Tight')
    expect(tight).toBeGreaterThan(0)
    expect(inter.slice(0, tight).every((family) => /^inter( |$)/i.test(family))).toBe(true)
    // the limit cuts after the order: a named family is never cut
    expect(families('pt', 1)).toEqual([families('pt')[0]])
  })

  // second review: a stop word of the interface language alone keeps the popularity order
  it("a query of the interface language's stop words alone keeps the order", () => {
    const popular = FONT_CATALOG.filter((font) => font.f.toLowerCase().includes('do')).map(
      (font) => font.f,
    )
    expect(searchFonts('do', 'all', { limit: 5000, lang: 'pt' }).map((f) => f.f)).toEqual(popular)
    expect(families('do', 5000)).not.toEqual(popular)
  })

  it('names first changes only the order of the fonts', () => {
    for (const query of ['sans', 'serif', 'mono', 'pt', 'noto', 'zzz']) {
      const expected = FONT_CATALOG.filter((font) => font.f.toLowerCase().includes(query))
      expect(new Set(families(query, 5000)), query).toEqual(new Set(expected.map((f) => f.f)))
    }
  })

  it('the Mono filter lists BIZ UDGothic, a fixed-width face Google files as sans', () => {
    expect(searchFonts('BIZ UDGothic', 'mono').map((f) => f.f)).toEqual(['BIZ UDGothic'])
  })
})
