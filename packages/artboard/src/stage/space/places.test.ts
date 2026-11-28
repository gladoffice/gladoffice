// SPDX-License-Identifier: Apache-2.0
// Places on the globe (docs/spec/slides-stage.md, Places on the globe).
import { describe, expect, it } from 'vitest'
import { findPlace, PLACES, searchPlaces } from './places'

const named = (name: string) => PLACES.find((place) => place.name === name)!

describe('places on the globe', () => {
  it('every place has a type, coordinates and an altitude in range', () => {
    const regions = PLACES.filter((place) => place.type === 'region')
    expect(regions.length).toBeGreaterThanOrEqual(200)
    expect(PLACES.filter((place) => place.type === 'continent').map((p) => p.name)).toEqual([
      'Africa',
      'Antarctica',
      'Asia',
      'Europe',
      'North America',
      'Oceania',
      'South America',
    ])
    expect(PLACES.filter((place) => place.type === 'ocean').map((p) => p.name)).toEqual([
      'Arctic Ocean',
      'Atlantic Ocean',
      'Indian Ocean',
      'Pacific Ocean',
    ])
    const names = new Set<string>()
    for (const { name, lat, lon, alt } of PLACES) {
      expect(names.has(name), name).toBe(false)
      names.add(name)
      expect(Math.abs(lat), name).toBeLessThanOrEqual(90)
      expect(Math.abs(lon), name).toBeLessThanOrEqual(180)
      expect(alt, name).toBeGreaterThanOrEqual(0.01)
      expect(alt, name).toBeLessThanOrEqual(2.5)
    }
  })

  it('the four owner-named entries exist with their exact names', () => {
    for (const name of ['Mainland China', 'Hong Kong', 'Macau', 'Taiwan'])
      expect(named(name).type, name).toBe('region')
    expect(PLACES.some((place) => place.name === 'China')).toBe(false)
    // positions near the real ones
    expect(named('Hong Kong').lat).toBeCloseTo(22.3, 0)
    expect(named('Macau').lon).toBeCloseTo(113.5, 0)
    expect(named('Taiwan').lon).toBeCloseTo(121, -1)
    expect(named('Mainland China').lon).toBeCloseTo(104, -1)
  })

  it("a place's altitude frames its extent: a larger territory sits higher", () => {
    const alt = (name: string) => named(name).alt
    expect(alt('Monaco')).toBeLessThan(alt('Belgium'))
    expect(alt('Belgium')).toBeLessThan(alt('France'))
    expect(alt('France')).toBeLessThan(alt('Mainland China'))
    expect(alt('Mainland China')).toBeLessThan(alt('Asia'))
    // a country's far overseas parts do not widen its view: France frames Europe's France
    expect(named('France').lat).toBeGreaterThan(40)
    expect(alt('France')).toBeLessThan(0.5)
    // a territory across the date line is framed where it lies, not around the world
    expect(Math.abs(named('Fiji').lon)).toBeGreaterThan(170)
    expect(alt('Fiji')).toBeLessThan(0.5)
  })

  it('searchPlaces finds a country, a continent and an ocean and gives each its type', () => {
    const first = (query: string) => searchPlaces(query, 8)[0]
    expect(first('France')).toMatchObject({ name: 'France', type: 'region' })
    expect(first('europe')).toMatchObject({ name: 'Europe', type: 'continent' })
    expect(first('Pacific')).toMatchObject({ name: 'Pacific Ocean', type: 'ocean' })
    expect(first('Paris')).toMatchObject({ name: 'Paris', type: 'city' })
    // a name shared by a city and a region finds both
    expect(searchPlaces('Hong Kong', 8).map(({ type }) => type)).toEqual(
      expect.arrayContaining(['city', 'region']),
    )
    // by a local name
    expect(searchPlaces('中国大陆', 8, { 'Mainland China': '中国大陆' })[0]?.name).toBe(
      'Mainland China',
    )
  })

  it('findPlace takes a name or an alias, a city first when both share a name', () => {
    expect(findPlace('ivory coast')?.name).toBe("Côte d'Ivoire")
    expect(findPlace('USA')).toMatchObject({ name: 'United States', type: 'region' })
    expect(findPlace('Singapore')?.type).toBe('city')
    expect(findPlace('Atlantis')).toBeNull()
  })
})
