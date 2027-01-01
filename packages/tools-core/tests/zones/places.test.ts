// SPDX-License-Identifier: Apache-2.0
import { LANGS, type Lang } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { findPlaces, isZone, loadPlaces } from '../../src/zones'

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
    expect(places.of('Etc/GMT-3')).toEqual({ zone: 'Etc/GMT-3', city: 'GMT-3', region: '' })
  })
})

describe('the search', () => {
  const first = async (lang: Lang, typed: string, count = 1) =>
    findPlaces(await loadPlaces(lang), typed)
      .slice(0, count)
      .map(({ zone }) => zone)
  it('takes a city, a country or a region in the interface language, or in English', async () => {
    expect(await first('zh', '东京')).toEqual(['Asia/Tokyo'])
    expect(await first('zh', '日本')).toEqual(['Asia/Tokyo'])
    expect(await first('zh', 'tokyo')).toEqual(['Asia/Tokyo'])
    expect(await first('de', 'japan')).toEqual(['Asia/Tokyo'])
    expect(await first('ar', 'باريس')).toEqual(['Europe/Paris'])
    expect(await first('pt', 'sao paulo')).toEqual(['America/Sao_Paulo'])
    expect(await first('en', 'chongqing')).toEqual(['Asia/Shanghai'])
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
      const zones = await first(lang, typed, 20)
      expect(zones[0]).toBe('Asia/Shanghai')
      for (const zone of ['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei'])
        expect(zones).toContain(zone)
    },
  )
  it('says Mainland China, and never more than the name of the others', async () => {
    const places = await loadPlaces('en')
    expect(
      ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei'].map(
        (zone) => places.of(zone).region,
      ),
    ).toEqual(['Mainland China', 'Mainland China', 'Hong Kong', 'Macau', 'Taiwan'])
  })
  it('finds nothing for nonsense', async () => {
    expect(await first('en', 'qqqq')).toEqual([])
  })
})
