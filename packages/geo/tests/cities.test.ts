// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { CITIES, findCity, searchCities } from '../src/cities'

describe('cities', () => {
  it('every city has a name and coordinates in range', () => {
    expect(CITIES.length).toBeGreaterThanOrEqual(243)
    const names = CITIES.map((city) => city.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    for (const { name, lat, lon } of CITIES) {
      expect(name.trim()).not.toBe('')
      expect(Math.abs(lat), name).toBeLessThanOrEqual(90)
      expect(Math.abs(lon), name).toBeLessThanOrEqual(180)
    }
  })

  it('names and aliases are unique', () => {
    const seen = new Set<string>()
    for (const city of CITIES) {
      for (const label of [city.name, ...(city.aliases ?? [])]) {
        const key = label
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .toLowerCase()
          .replace(/[\s.-]/g, '')
        expect(seen.has(key), label).toBe(false)
        seen.add(key)
        expect(findCity(label)).toBe(city)
      }
    }
  })

  it('findCity finds New York by NYC and Paris by paris, ignoring case and accents (sao paulo)', () => {
    expect(findCity('N.Y.C.')?.name).toBe('New York')
    expect(findCity('paris')?.name).toBe('Paris')
    expect(findCity(' SAO-PAULO ')?.name).toBe('São Paulo')
    expect(findCity('MÜNCHEN')?.name).toBe('Munich')
    expect(findCity('St. Petersburg')?.name).toBe('Saint Petersburg')
    expect(findCity('Par')).toBeNull()
    expect(findCity('')).toBeNull()
  })

  it('searchCities lists prefix matches first', () => {
    expect(searchCities('kíng', 2).map((city) => city.name)).toEqual(['Kingston', 'Kingstown'])
    expect(searchCities('king').map((city) => city.name)).toContain('Beijing')
    expect(searchCities('Pek', 1)[0]?.name).toBe('Beijing')
    expect(searchCities('L.A.', 1)[0]?.name).toBe('Los Angeles')
    expect(searchCities('king', 0)).toEqual([])
    expect(searchCities('  ')).toEqual([])
  })

  it.each([
    ['Paris', 48.86, 2.35],
    ['New York', 40.71, -74.01],
    ['Tokyo', 35.68, 139.69],
    ['Sydney', -33.87, 151.21],
    ['Rio de Janeiro', -22.91, -43.17],
    ['Cape Town', -33.92, 18.42],
    ['Reykjavík', 64.15, -21.94],
    ['Wellington', -41.29, 174.78],
    ['Beijing', 39.9, 116.4],
    ['Moscow', 55.76, 37.62],
  ] as const)('locates %s within 0.3 degrees of its centre', (name, lat, lon) => {
    const city = findCity(name)
    expect(city).not.toBeNull()
    expect(Math.abs(city!.lat - lat)).toBeLessThanOrEqual(0.3)
    expect(Math.abs(city!.lon - lon)).toBeLessThanOrEqual(0.3)
  })
})
