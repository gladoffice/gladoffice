// SPDX-License-Identifier: MIT
import { readFileSync, readdirSync } from 'node:fs'
import { brotliCompressSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { CATALOGUE_NAME_LANGS } from '../scripts/translations-core.mjs'

const read = (file: string) => readFileSync(new URL(file, import.meta.url))
const json = (file: string) => JSON.parse(read(file).toString())

describe('category catalogue', () => {
  it('category files cover every template without duplicate metadata', () => {
    const summary = json('./index.json') as { id: string; category: string }[]
    const ids: string[] = []
    for (const category of new Set(summary.map((m) => m.category))) {
      const metas = json(`./catalog/${category}.json`) as { id: string; category: string }[]
      const search = json(`./search/${category}.json`)
      expect(metas.every((m) => m.category === category)).toBe(true)
      expect(Object.keys(search.extras).sort()).toEqual(metas.map((m) => m.id).sort())
      expect(Object.keys(search)).toEqual(['extras'])
      ids.push(...metas.map((m) => m.id))
    }
    // one lexicon shard per language, each with most concepts
    for (const lang of json('./lexicon-langs.json') as string[])
      expect(Object.keys(json(`./search/lexicon.${lang}.json`)).length, lang).toBeGreaterThan(1000)
    expect(ids.sort()).toEqual(summary.map((m) => m.id).sort())
    // names files: a reader language of a category, naming only its templates
    for (const file of readdirSync(new URL('./catalog/', import.meta.url))) {
      const match = file.match(/^([a-z-]+)\.([a-zA-Z-]+)\.json$/)
      if (!match) continue
      const [, category, lang] = match
      expect(CATALOGUE_NAME_LANGS, file).toContain(lang)
      const own = new Set(summary.filter((m) => m.category === category).map((m) => m.id))
      expect(
        Object.keys(json(`./catalog/${file}`)).every((id) => own.has(id)),
        file,
      ).toBe(true)
    }
    expect(new Set(ids).size).toBe(ids.length)
    for (const m of summary)
      expect(
        Object.keys(m)
          .filter((key) => key !== 'tr')
          .sort(),
      ).toEqual(['category', 'id'])
  })

  it('catalogue payloads stay within their Brotli budgets', { timeout: 180_000 }, () => {
    const bytes = (file: string) => brotliCompressSync(read(file)).length
    expect(bytes('./index.json') + bytes('./shelf.json')).toBeLessThan(250 * 1024)
    for (const file of readdirSync(new URL('./catalog/', import.meta.url)))
      expect(bytes(`./catalog/${file}`), file).toBeLessThan(256 * 1024)
    for (const file of readdirSync(new URL('./search/', import.meta.url)))
      expect(bytes(`./search/${file}`), file).toBeLessThan(
        // a reader fetches the shard of each language they type in
        file.startsWith('lexicon.') ? 128 * 1024 : 1024 * 1024,
      )
  })
})

it('Home shelf candidates preserve every UI language selection', async () => {
  const { pickOnePerCategory } = await import('../../artboard/src/gallery/shelves')
  const candidates = json('./shelf.json')
  const categories = [...new Set<string>(candidates.map((m: { category: string }) => m.category))]
  const all = categories
    .flatMap((category) => json(`./catalog/${category}.json`))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  for (const locale of [
    'en',
    'zh',
    'zh-TW',
    'fr',
    'de',
    'es',
    'ja',
    'pt',
    'ar',
    'cs',
    'he',
    'hi',
    'id',
    'it',
    'ko',
    'ms',
    'nl',
    'pl',
    'ru',
    'th',
    'vi',
  ]) {
    const options = { categories, locale }
    expect(
      pickOnePerCategory(candidates, options).map((m) => m.id),
      locale,
    ).toEqual(pickOnePerCategory(all, options).map((m) => m.id))
  }
})
