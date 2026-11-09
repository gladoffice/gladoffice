// SPDX-License-Identifier: Apache-2.0
import { gzipSync } from 'node:zlib'
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { ITEMS } from '../src/items/types'
import { packBrowse, packSearch } from '../src/picker/pack'
import { browseData, searchData } from '../tools/picker/data'
import { readJson } from '../tools/lib/data'

const styles = readJson<{ id: string; name: Record<string, string> }[]>('data/styles.json')
const size = (v: unknown) => gzipSync(JSON.stringify(v)).length

describe('picker data', () => {
  const en = browseData('en')

  it('lists every style with its facets and pictures', () => {
    expect(en.styles.map((s) => s.id)).toEqual(styles.map((s) => s.id))
    const u = en.styles.find((s) => s.id === 'ukiyo-e')!
    expect(u.name).toBe(styles.find((s) => s.id === 'ukiyo-e')!.name.en)
    expect(u.pictures).toEqual(expect.arrayContaining(['ukiyo-e--still', 'ukiyo-e--scene']))
    expect(Object.keys(u.facets.temperament)).toHaveLength(8)
    expect(en.tree.length).toBe(13)
    expect(en.facets.axes).toHaveLength(8)
  })

  it('names options of every item, from-style colours left out', () => {
    for (const item of ITEMS) expect(en.options[item]!.length).toBeGreaterThan(0)
    expect(en.options.colour!.some((o) => o.id.startsWith('from-style:'))).toBe(false)
  })

  it('translates, with zh-TW generated and English as the fallback', () => {
    const zh = browseData('zh')
    const tw = browseData('zh-TW')
    const card = (d: typeof zh) => d.styles.find((s) => s.id === 'ukiyo-e')!.name
    expect(card(zh)).not.toBe(card(en))
    expect(card(tw)).not.toBe(card(zh))
    expect(tw.tree[0]!.name).not.toBe(zh.tree[0]!.name)
  })

  it('searches names, keywords and aliases', () => {
    const doc = searchData('en').find((d) => d.id === 'ukiyo-e')!
    expect(doc.terms.length).toBeGreaterThan(3)
    const zh = searchData('zh').find((d) => d.id === 'ukiyo-e')!
    expect(zh.terms).toContain(styles.find((s) => s.id === 'ukiyo-e')!.name.en)
  })

  it('searches all keywords, tag words and category names, in the language and English', () => {
    const zh = searchData('zh').find((d) => d.id === 'rage-comic')!
    const en = searchData('en').find((d) => d.id === 'rage-comic')!
    // every keyword: the Chinese 'funny face comic' was cut with the old budget (owner report, 2026-11-09)
    expect(zh.terms).toEqual(expect.arrayContaining(['搞笑脸漫画', '整蛊漫画', 'troll comic']))
    // a tag's words (intensity-exaggerated) and the category names, in both languages
    expect(zh.terms).toEqual(expect.arrayContaining(['夸张', '网络美学', 'exaggerated']))
    expect(en.terms).toEqual(expect.arrayContaining(['exaggerated', 'Digital and internet', 'Internet aesthetics']))
    expect(zh.terms.indexOf('夸张')).toBeLessThan(zh.terms.indexOf('Rage comic'))
  })

  it('gives the styles a synonym group names every word of the group (data/synonyms.json)', () => {
    const anime = searchData('en')
      .filter((d) => d.terms.some((t) => /\b(anime|manga)\b/i.test(t)))
      .map((d) => d.id)
      .sort()
    expect(anime).toContain('shoujo')
    for (const [lang, word] of [
      ['en', 'anime'],
      ['en', 'manga'],
      ['zh', '日漫'],
      ['zh-TW', '日漫'],
      ['ja', 'アニメ'],
      ['ko', '애니'],
      ['fr', 'manga'],
    ] as const) {
      const hits = searchData(lang).filter((d) => d.terms.includes(word))
      expect(hits.map((d) => d.id).sort(), `${lang} ${word}`).toEqual(anime)
    }
  })

  it('stays within the budgets in every language', () => {
    for (const lang of LANGS) {
      expect(size(packBrowse(browseData(lang))), `browse ${lang}`).toBeLessThanOrEqual(80 * 1024)
      expect(size(packSearch(searchData(lang))), `search ${lang}`).toBeLessThanOrEqual(320 * 1024)
    }
  })
})
