// SPDX-License-Identifier: Apache-2.0
// The globe places' names in every language (docs/spec/slides-stage.md, Places on the globe).
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { PLACES, searchPlaces } from '../places'
import { placeNamesEnglish } from './en'
import { loadPlaceNames } from '.'

const keys = Object.keys(placeNamesEnglish).sort()

describe('the place names set', () => {
  it("lists exactly the place table's English names", () => {
    expect(keys).toEqual(PLACES.map((place) => place.name).sort())
    for (const [name, value] of Object.entries(placeNamesEnglish)) expect(value).toBe(name)
  })

  it.each(LANGS.filter((lang) => lang !== 'en'))(
    '%s has a name for every place, none empty or with a |context',
    async (lang) => {
      const names = await loadPlaceNames(lang)
      expect(Object.keys(names).sort()).toEqual(keys)
      for (const [name, local] of Object.entries(names)) {
        expect(local.trim(), name).not.toBe('')
        expect(local, name).not.toContain('|')
      }
    },
  )

  it('English needs no table: a place shows its own name', async () => {
    expect(await loadPlaceNames('en')).toEqual({})
  })

  it('names the four owner-named entries as the owner gave them in Chinese', async () => {
    const zh = await loadPlaceNames('zh')
    expect([zh['Mainland China'], zh['Hong Kong'], zh.Macau, zh.Taiwan]).toEqual([
      '中国大陆',
      '香港',
      '澳门',
      '台湾',
    ])
  })

  it('a local name finds its place, and the English name still does', async () => {
    const names = await loadPlaceNames('zh')
    expect(searchPlaces('中国大陆', 3, names)[0]?.name).toBe('Mainland China')
    expect(searchPlaces(names.France!, 3, names)[0]?.name).toBe('France')
    expect(searchPlaces('france', 3, names)[0]?.name).toBe('France')
  })
})
