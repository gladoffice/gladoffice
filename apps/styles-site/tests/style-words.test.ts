// SPDX-License-Identifier: Apache-2.0
// A style's aliases, keywords and tags (docs/spec/styles-site.md, Languages, Pages, Search).
import { beforeAll, expect, it } from 'vitest'
import { buildSiteData } from '../src/lib/build-data'
import { fold, matches, queryExpansion } from '../src/lib/search-core'
import { alternateNames, searchEntries, wordRows } from '../src/lib/style-words'
import { readLexicon, styleSynonyms } from '../src/lib/synonyms'
import { SITE_LANGS, type SiteData, type SiteLang, type Style } from '../src/lib/types'

let data: SiteData
beforeAll(async () => {
  data = await buildSiteData()
}, 300_000)

const styleOf = (id: string) => data.styles.find((s) => s.id === id)!
const lower = (list: string[]) => list.map((t) => t.toLowerCase())

it('the build data keeps aliases, keywords and tags apart in every language', () => {
  const rage = styleOf('rage-comic')
  // owner report 2026-11-09: a Chinese keyword of the style, which is no alias
  expect(rage.keywords.zh).toContain('搞笑脸漫画')
  expect(rage.aliases.zh).not.toContain('搞笑脸漫画')
  expect(rage.keywords['zh-TW'].some((t) => t.includes('搞笑'))).toBe(true)
  expect(rage.keywords.en).toContain('rage face')
  expect(rage.tags).toEqual(['fidelity-distorted', 'intensity-exaggerated'])
  expect(data.tags['maturity-childlike']).toMatchObject({ axis: 'maturity', pole: 1 })
  expect(data.tags['luminance-dark']).toMatchObject({ axis: 'luminance', pole: -1 })
  expect(data.tags['boldness-bold']!.words.zh).toContain('大胆')
  for (const s of data.styles)
    for (const lang of SITE_LANGS) {
      const name = s.names[lang].toLowerCase()
      const aliases = lower(s.aliases[lang])
      const keywords = lower(s.keywords[lang])
      expect(aliases, `${s.id} ${lang}`).not.toContain(name)
      expect(keywords, `${s.id} ${lang}`).not.toContain(name)
      expect(
        keywords.filter((k) => aliases.includes(k)),
        `${s.id} ${lang}`,
      ).toEqual([])
      expect(new Set(keywords).size, `${s.id} ${lang}`).toBe(keywords.length)
      for (const t of s.tags) expect(data.tags[t], t).toBeDefined()
    }
  // only the alias file's names are aliases: English has real everyday ones for about four
  // in ten styles (owner decision, 2026-11-09), none for the rest
  const withAliases = data.styles.filter((s) => s.aliases.en.length).length
  expect(withAliases).toBeGreaterThan(400)
  expect(withAliases).toBeLessThan(data.styles.length * 0.6)
  expect(data.styles.filter((s) => s.keywords.de.length).length).toBeGreaterThan(500)
})

const index = (lang: SiteLang) =>
  searchEntries(data.styles, lang, data.tags, data.browse[lang].axes)
const found = (lang: SiteLang, q: string) => matches(index(lang), fold(q)).map((e) => e[0])

it("search finds a style by its keywords and its tags in the page's language", () => {
  // owner report 2026-11-09: a Chinese keyword found nothing on the Chinese pages
  expect(found('zh', '搞笑')).toContain('rage-comic')
  expect(found('zh-TW', '搞笑')).toContain('rage-comic')
  // a tag's name as the mood filter names its pole, and a tag's own keyword
  const childlike = data.browse.zh.axes.find((a) => a.id === 'maturity')!.high
  const tagged = data.styles.filter((s) => s.tags.includes('maturity-childlike')).map((s) => s.id)
  expect(found('zh', childlike)).toEqual(expect.arrayContaining(tagged))
  expect(found('zh', '敢于突破')).toEqual(
    expect.arrayContaining(
      data.styles.filter((s) => s.tags.includes('boldness-bold')).map((s) => s.id),
    ),
  )
  // English words on other pages, as before
  expect(found('fr', 'rage face')).toContain('rage-comic')
  // the second name shown is an alias, never a keyword
  const rage = index('zh').find((e) => e[0] === 'rage-comic')!
  expect(rage[3]).not.toBe('搞笑脸漫画')
})

// owner decision, 2026-11-09 (docs/spec/styles-site.md, Search)
it('the Chinese for funny finds rage-comic on the Chinese pages, and the Chinese for humor finds it through the lexicon', () => {
  for (const lang of ['zh', 'zh-TW'] as const) {
    const entries = index(lang)
    const synonyms = styleSynonyms(entries, [readLexicon(lang), readLexicon('en')])
    const expansion = queryExpansion(synonyms)
    const ids = (q: string) => matches(entries, fold(q), expansion).map((e) => e[0])
    expect(ids('搞笑'), lang).toContain('rage-comic')
    expect(ids('幽默'), lang).toContain('rage-comic')
    // exact hits first: a style that says the word for humor itself comes before rage-comic
    const exact = matches(entries, fold('幽默')).map((e) => e[0])
    expect(ids('幽默').slice(0, exact.length), lang).toEqual(exact)
    // the file stays small: only concepts that can matter for styles
    const size = JSON.stringify(synonyms).length
    expect(size, lang).toBeLessThan(400 * 1024)
  }
})

// owner decision, 2026-11-10 (docs/spec/template-semantics.md, Search in every language): English
// has a synonym table too, the lexicon's `en` shard
it('an English synonym finds a style whose words say only another word for it', () => {
  const entries = index('en')
  const expansion = queryExpansion(styleSynonyms(entries, [readLexicon('en')]))
  const ids = (q: string) => matches(entries, fold(q), expansion).map((e) => e[0])
  // rage-comic says "humorous", "comedic" and "silly", none of these
  for (const q of ['hilarious', 'amusing', 'goofy', 'wacky']) {
    expect(
      matches(entries, fold(q)).map((e) => e[0]),
      q,
    ).not.toContain('rage-comic')
    expect(ids(q), q).toContain('rage-comic')
  }
  // a word with no synonym stays as it was
  expect(ids('zzzz')).toEqual([])
})

it('the style page shows its aliases, keywords and tags, all of them, as three rows', () => {
  const rage = styleOf('rage-comic')
  const rows = wordRows(rage, 'zh', data.tags, data.browse.zh.axes)
  expect(rows.map((r) => r.key)).toEqual(
    rage.aliases.zh.length
      ? ['alsoCalled', 'keywordsLabel', 'tagsLabel']
      : ['keywordsLabel', 'tagsLabel'],
  )
  const keywords = rows.find((r) => r.key === 'keywordsLabel')!
  // no cap: every keyword, more than the old eight
  expect(rage.keywords.zh.length).toBeGreaterThan(8)
  expect(keywords.items.map((i) => i.name)).toEqual(rage.keywords.zh)
  expect(keywords.items.every((i) => !i.href)).toBe(true)
  const tags = rows.find((r) => r.key === 'tagsLabel')!
  const fidelity = data.browse.zh.axes.find((a) => a.id === 'fidelity')!
  expect(tags.items[0]).toEqual({ name: fidelity.high, href: '/zh/styles/?mood=fidelity:1' })
  expect(wordRows(rage, 'en', data.tags, data.browse.en.axes).at(-1)!.items[1]).toEqual({
    name: 'exaggerated',
    href: '/styles/?mood=intensity:1',
  })
  // a style with no aliases, keywords or tags has no rows
  const bare: Style = {
    ...rage,
    aliases: { ...rage.aliases, en: [] },
    keywords: { ...rage.keywords, en: [] },
    tags: [],
  }
  expect(wordRows(bare, 'en', data.tags, data.browse.en.axes)).toEqual([])
})

it('the JSON-LD alternate names are the aliases only, once each', () => {
  const rage = styleOf('rage-comic')
  const names = alternateNames(
    { ...rage, aliases: { ...rage.aliases, zh: ['暴漫甲', '暴漫甲', rage.names.zh] } },
    'zh',
  )
  expect(names).toEqual(['暴漫甲'])
  for (const s of data.styles.slice(0, 50)) {
    expect(alternateNames(s, 'en')).toEqual(s.aliases.en)
    expect(alternateNames(s, 'zh').some((n) => s.keywords.zh.includes(n))).toBe(false)
  }
})
