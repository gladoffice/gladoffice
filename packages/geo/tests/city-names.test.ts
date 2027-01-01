// SPDX-License-Identifier: Apache-2.0
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { CITIES, findCity, searchCities } from '../src/cities'
import { cityNamesEnglish } from '../src/city-names/en'
import { loadCityNames } from '../src/city-names'

const keys = Object.keys(cityNamesEnglish).sort()

describe('the city names set', () => {
  it("lists exactly the city table's English names", () => {
    expect(keys).toEqual(CITIES.map((city) => city.name).sort())
    for (const [name, value] of Object.entries(cityNamesEnglish)) expect(value).toBe(name)
  })

  it.each(LANGS.filter((lang) => lang !== 'en'))(
    '%s has a name for every city, none empty or with a |context',
    async (lang) => {
      const names = await loadCityNames(lang)
      expect(Object.keys(names).sort()).toEqual(keys)
      for (const [name, local] of Object.entries(names)) {
        expect(local.trim(), name).not.toBe('')
        expect(local, name).not.toContain('|')
      }
    },
  )

  it('English needs no table: a city shows its own name', async () => {
    expect(await loadCityNames('en')).toEqual({})
  })

  it('names the capitals the way each language writes them', async () => {
    const vienna = (await Promise.all(['de', 'fr', 'ja', 'zh', 'ru', 'ar'].map(loadCityNames))).map(
      (names) => names.Vienna,
    )
    expect(vienna).toEqual(['Wien', 'Vienne', 'ウィーン', '维也纳', 'Вена', 'فيينا'])
  })
})

describe('searching by a local name', () => {
  it.each([
    ['zh', '维也纳', 'Vienna'],
    ['zh', '迪拜', 'Dubai'],
    ['ru', 'Вена', 'Vienna'],
    ['ru', 'санкт-петербург', 'Saint Petersburg'],
    ['ar', 'فيينا', 'Vienna'],
    ['ar', 'مدريد', 'Madrid'],
  ])('in %s, %s finds %s first, and the English name still does', async (lang, local, english) => {
    const names = await loadCityNames(lang)
    expect(searchCities(local, 3, names)[0]?.name).toBe(english)
    expect(searchCities(english.toLowerCase(), 3, names)[0]?.name).toBe(english)
    // the table is a view: the city and its stable name are the table's
    expect(searchCities(local, 3, names)[0]).toBe(findCity(english))
  })

  it('a prefix of the local name finds the city, and an English alias too', async () => {
    const names = await loadCityNames('ru')
    expect(searchCities('вен', 3, names).map((city) => city.name)).toContain('Vienna')
    expect(searchCities('peking', 1, names)[0]?.name).toBe('Beijing')
  })

  it('without a table the search is the English one', () => {
    expect(searchCities('Wien', 3)).toEqual(searchCities('Wien', 3, {}))
    expect(searchCities('vien', 1)[0]?.name).toBe('Vienna')
  })
})
