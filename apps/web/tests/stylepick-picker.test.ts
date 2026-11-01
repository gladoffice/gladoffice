// SPDX-License-Identifier: Apache-2.0
// The picker adapter (docs/spec/editors.md, Style picker): stylepick's picker entry
// over its static data, the files the build writes (tools/engine/build-static.ts).
import { describe, expect, it, vi } from 'vitest'
import type { Lang } from '@gladoffice/i18n'
import {
  browsePath,
  descriptionPath,
  searchPath,
  styleNamesPath,
} from '@gladoffice/stylepick/picker'
import { staticFiles } from '../../../packages/stylepick/tools/engine/build-static'
import { categoryId, filterCards } from '../../../packages/artboard/src/stylepicker/filter'
import { buildStyleSearch } from '../../../packages/artboard/src/stylepicker/search'
import { createPicker } from '../src/stylepick-picker'

const files = staticFiles()
const read = vi.fn(async (path: string) => {
  const content = files.get(path)
  if (content === undefined) throw new Error(`${path}: HTTP 404`)
  return JSON.parse(content) as unknown
})

describe('the picker adapter', () => {
  it('the picker reads its language and falls back to English', async () => {
    const picker = createPicker(read)
    const fr = await picker.browse('fr')
    expect(read).toHaveBeenCalledWith(browsePath('fr'))
    const woodcut = fr.listStyles().find((s) => s.id === 'woodcut')
    expect(woodcut?.pictures).toContain('woodcut--still')
    expect(fr.optionName('colour', 'from-style:woodcut')).not.toBe('from-style:woodcut')
    expect(fr.optionsFor('colour', { id: 'woodcut' })[0]).toBe('from-style:woodcut')
    const round = fr.startSession(7).round()
    expect(round.a).toMatch(/--still$/)
    expect(fr.facetDefs().regions.every((r) => r.codes?.length)).toBe(true)
    // a language without its own file reads English
    const other = await picker.browse('xx')
    expect(read).toHaveBeenCalledWith(browsePath('en'))
    expect(other.listStyles().length).toBe(fr.listStyles().length)
    // search on demand
    const docs = await picker.searchDocs('ja')
    expect(read).toHaveBeenCalledWith(searchPath('ja'))
    expect(docs.find((d) => d.id === 'woodcut')?.terms.length).toBeGreaterThan(0)
  })

  // docs/spec/shell.md, Preview facts link to the gallery
  it("a preview's style names come from their own small file, the browse data's names", async () => {
    for (const locale of ['en', 'zh', 'zh-TW', 'ar']) {
      read.mockClear()
      const names = await createPicker(read).styleNames(locale)
      expect(read.mock.calls.map(([path]) => path)).toEqual([styleNamesPath(locale)])
      const cards = (await createPicker(read).browse(locale)).listStyles()
      expect(names).toEqual(Object.fromEntries(cards.map((card) => [card.id, card.name])))
    }
    // a language without its own file reads English
    expect(await createPicker(read).styleNames('xx')).toEqual(
      await createPicker(read).styleNames('en'),
    )
  })

  it('every leaf category of the real browse data shows its styles', async () => {
    for (const locale of ['en', 'zh']) {
      const data = await createPicker(read).browse(locale)
      const cards = data.listStyles()
      const leaves = data
        .categoryTree()
        .flatMap((group) => (group.children ?? []).map((child) => ({ group, child })))
      expect(leaves.length).toBeGreaterThan(20)
      let listed = 0
      for (const { group, child } of leaves) {
        const shown = filterCards(cards, { category: categoryId(group.id, child.id) })
        expect(shown.length, `${group.id}/${child.id}`).toBeGreaterThan(0)
        expect(shown.every((card) => card.category.startsWith(`${group.id}/`))).toBe(true)
        listed += shown.length
      }
      // every style is in exactly one leaf
      expect(listed).toBe(cards.length)
    }
  })

  it('style names match as they are typed, before the keyword index', async () => {
    const picker = createPicker(read)
    const en = buildStyleSearch(await picker.searchDocs('en'))
    const names = new Map(
      (await picker.browse('en')).listStyles().map((card) => [card.id, card.name]),
    )
    // a stopword and a one- or two-letter last word still find the name
    expect(en('de s')[0]).toBe('de-stijl')
    expect(en('De st')[0]).toBe('de-stijl')
    expect(en('de sti')[0]).toBe('de-stijl')
    expect(en('bau')[0]).toBe('bauhaus')
    expect(en('ukiyo')[0]).toBe('ukiyo-e')
    // one letter: names that start with it first, Bauhaus among them
    const b = en('b')
    expect(b.slice(0, 20)).toContain('bauhaus')
    expect(b.slice(0, 10).every((id) => /^b/i.test(names.get(id)!))).toBe(true)
    // keywords still match, after the names
    expect(en('mondrian')).toContain('de-stijl')
    // CJK names by their start
    const zh = buildStyleSearch(await picker.searchDocs('zh'))
    expect(zh('风格')[0]).toBe('de-stijl')
    expect(zh('浮世')[0]).toBe('ukiyo-e')
  })

  it('the description adapter reads one bucket of the language, once, and none without descriptions', async () => {
    const picker = createPicker(read)
    read.mockClear()
    const fr = await picker.describe('bauhaus', 'fr')
    expect(fr).toBe(JSON.parse(files.get(descriptionPath('bauhaus', 'fr')!)!).bauhaus)
    expect(fr).toMatch(/\S/)
    await picker.describe('bauhaus', 'fr')
    // another style of the same bucket reads nothing new
    const bucket = JSON.parse(files.get(descriptionPath('bauhaus', 'fr')!)!) as Record<
      string,
      string
    >
    const other = Object.keys(bucket).find((id) => id !== 'bauhaus')!
    expect(await picker.describe(other, 'fr')).toBe(bucket[other])
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(descriptionPath('bauhaus', 'fr'))
    // zh-TW is served; a language without descriptions reads nothing and shows none
    expect(await picker.describe('bauhaus', 'zh-TW')).toMatch(/[\u4e00-\u9fff]/)
    read.mockClear()
    expect(await picker.describe('bauhaus', 'xx' as Lang)).toBeUndefined()
    expect(await picker.describe('no-such-style', 'en')).toBeUndefined()
    expect(read).toHaveBeenCalledTimes(1)
  })
})
