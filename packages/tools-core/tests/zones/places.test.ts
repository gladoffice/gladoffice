// SPDX-License-Identifier: Apache-2.0
import { LANGS, type Lang } from '@gladoffice/i18n'
import { normalize } from '@gladoffice/i18n/search-rank'
import { describe, expect, it } from 'vitest'
import { CITIES } from '@gladoffice/geo/cities'
import { findPlaces, isZone, loadPlaces, offsetAt } from '../../src/zones'
import { CITY_ZONES } from '../../src/zones/city-zones'
import { CAPITALS, EXPECTED, LARGEST } from './large-cities'

/** a partial match, such as Salvador's San Salvador, is another city */
const findsByName = (city: string, typed: string) =>
  normalize(city).split(' ').join('').startsWith(normalize(typed).split(' ').join('')) ||
  city === `New ${typed}`

describe('places', () => {
  it.each(LANGS)('have a name each in %s', async (lang) => {
    const { all } = await loadPlaces(lang)
    expect(all.length).toBeGreaterThan(400)
    expect(all.filter(({ city }) => !city)).toEqual([])
    expect(all.filter(({ zone, region }) => !region && zone !== 'Etc/UTC')).toEqual([])
  })
  it('are zones of this runtime', async () => {
    const { all } = await loadPlaces('en')
    expect(all.filter(({ zone }) => !isZone(zone))).toEqual([])
  })
  it('are in the language, and have names of their own outside Latin script', async () => {
    const tokyo = async (lang: Lang) => (await loadPlaces(lang)).of('Asia/Tokyo')
    expect(await tokyo('zh')).toMatchObject({ city: '东京', region: '日本' })
    expect(await tokyo('zh-TW')).toMatchObject({ city: '東京' })
    expect(await tokyo('es')).toMatchObject({ city: 'Tokio', region: 'Japón' })
    const arabic = (await loadPlaces('ar')).all.filter(({ city }) => /[a-z]/i.test(city))
    expect(arabic.map(({ city }) => city)).toEqual(['UTC'])
  })
  it('are found by any name of their zone', async () => {
    const places = await loadPlaces('en')
    for (const zone of ['Asia/Calcutta', 'Asia/Kolkata'])
      expect(places.of(zone)).toMatchObject({ zone: 'Asia/Calcutta', city: 'Kolkata' })
    expect(places.of('Etc/GMT-3')).toMatchObject({ zone: 'Etc/GMT-3', city: 'GMT-3', region: '' })
    expect(places.of('Mars/Base')).toBeUndefined()
  })
})

describe('the cities of our table', () => {
  it('have a zone each that Intl knows, named as the list of zones names it', async () => {
    expect(Object.keys(CITY_ZONES).sort()).toEqual(CITIES.map(({ name }) => name).sort())
    const places = await loadPlaces('en')
    for (const [name, zone] of Object.entries(CITY_ZONES)) {
      expect(isZone(zone), name).toBe(true)
      expect(places.of(name), name).toMatchObject({ zone })
      expect(places.of(zone)?.zone, name).toBe(zone)
    }
  })
  it('keep clocks that fit where they are', () => {
    for (const { name, lon } of CITIES) {
      // standard time is the year's least offset but where summer is the other way round (Dublin)
      const offset = Math.min(
        ...[0, 6].map((month) => offsetAt(CITY_ZONES[name]!, Date.UTC(2027, month, 15))),
      )
      const away = Math.abs(((offset / 60 - lon / 15 + 36) % 24) - 12)
      expect(away, name).toBeLessThan(3.2)
    }
  })
  it.each(LANGS)('are listed once in %s', async (lang) => {
    const { all } = await loadPlaces(lang)
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length)
    const inOneRegion = all.map(({ city, region, zone }) => `${city}, ${region}, ${zone}`)
    expect(inOneRegion.filter((each, at) => inOneRegion.indexOf(each) !== at)).toEqual([])
  })
  it('give Pristina its own region', async () => {
    expect((await loadPlaces('en')).of('Pristina')?.region).toBe('Kosovo')
  })
})

describe('the search', () => {
  it('finds every capital, the hundred largest cities and others a person expects, by name and first', async () => {
    const places = await loadPlaces('en')
    const missing = [...CAPITALS, ...LARGEST, ...EXPECTED].filter(
      (name) => !findsByName(findPlaces(places, name)[0]?.city ?? '', name),
    )
    expect(missing).toEqual([])
  })

  const first = async (lang: Lang, typed: string, count = 1) =>
    findPlaces(await loadPlaces(lang), typed)
      .slice(0, count)
      .map(({ id }) => id)
  it('takes a city, a country or a region in the interface language, or in English', async () => {
    expect(await first('zh', '东京')).toEqual(['Asia/Tokyo'])
    expect(await first('zh', '日本')).toEqual(['Asia/Tokyo'])
    expect(await first('zh', 'tokyo')).toEqual(['Asia/Tokyo'])
    expect(await first('de', 'japan')).toEqual(['Asia/Tokyo'])
    expect(await first('ar', 'باريس')).toEqual(['Europe/Paris'])
    expect(await first('pt', 'sao paulo')).toEqual(['America/Sao_Paulo'])
    expect(await first('en', 'harbin')).toEqual(['Harbin'])
    expect(await first('zh', '北京')).toEqual(['Beijing'])
    expect(await first('zh', '旧金山')).toEqual(['San Francisco'])
    expect(await first('ru', 'мумбаи')).toEqual(['Mumbai'])
    expect(await first('en', 'utc')).toEqual(['Etc/UTC'])
  })
  it('puts the cities a country’s times are known by first', async () => {
    expect((await first('en', 'united states', 7)).sort()).toEqual([
      'America/Adak',
      'America/Chicago',
      'America/Denver',
      'America/Juneau',
      'America/Los_Angeles',
      'America/New_York',
      'Pacific/Honolulu',
    ])
  })
  it.each([
    ['en', 'China'],
    ['zh', '中国'],
    ['fr', 'Chine'],
    ['ar', 'الصين'],
  ] as const)(
    'finds Mainland China, Hong Kong, Macau and Taiwan in %s by %s',
    async (lang, typed) => {
      const zones = await first(lang, typed, 6)
      expect(zones[0]).toBe('Beijing')
      for (const zone of ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei'])
        expect(zones).toContain(zone)
    },
  )
  it('says Mainland China, and never more than the name of the others', async () => {
    const places = await loadPlaces('en')
    expect(
      ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei'].map(
        (zone) => places.of(zone)?.region,
      ),
    ).toEqual(['Mainland China', 'Mainland China', 'Hong Kong', 'Macau', 'Taiwan'])
    expect(places.of('Asia/Macau')?.city).toBe('Macau')
  })
  it.each(LANGS)('calls the cities Hong Kong and Macau as the regions in %s', async (lang) => {
    const places = await loadPlaces(lang)
    for (const zone of ['Asia/Hong_Kong', 'Asia/Macau'])
      expect(places.of(zone)?.city).toBe(places.of(zone)?.region)
    expect(findPlaces(places, 'Macao')[0]?.zone).toBe('Asia/Macau')
  })
  it('finds the United States, the United Kingdom and the Emirates by USA, UK and UAE', async () => {
    expect(await first('en', 'usa')).toEqual(['America/New_York'])
    expect(await first('de', 'UK')).toEqual(['Europe/London'])
    const emirates = findPlaces(await loadPlaces('en'), 'UAE')[0]
    expect(emirates?.region).toBe('United Arab Emirates')
  })
  it('a country begins with the city people expect, before cities with its name in theirs', async () => {
    expect(await first('en', 'india')).toEqual(['New Delhi'])
    expect(await first('en', 'spain')).toEqual(['Europe/Madrid'])
    expect(await first('en', 'united states')).toEqual(['America/New_York'])
    expect(await first('fr', 'Australie')).toEqual(['Australia/Sydney'])
    expect(await first('zh', '俄罗斯')).toEqual(['Europe/Moscow'])
    expect(await first('en', 'mexico')).toEqual(['America/Mexico_City'])
  })
  it('finds nothing for nonsense', async () => {
    expect(await first('en', 'qqqq')).toEqual([])
  })
})
