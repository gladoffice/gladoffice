// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  decodeCountries,
  decodePlaces,
  findCountry,
  findPlace,
  greatCircle,
  project,
  splitAtSeam,
} from '../src/index'

const ring = (...pts: [number, number][]) => {
  const out: number[] = []
  let px = 0
  let py = 0
  pts.forEach(([x, y], i) => {
    const qx = Math.round(x * 100)
    const qy = Math.round(y * 100)
    out.push(i ? qx - px : qx, i ? qy - py : qy)
    px = qx
    py = qy
  })
  return out
}

const COUNTRIES = decodeCountries({
  v: 1,
  q: 100,
  source: 'test',
  countries: [
    {
      id: 'FRA',
      a2: 'FR',
      name: 'France',
      names: ['French Republic', 'Fr.'],
      label: [2.4, 46.7],
      rings: [ring([-4, 43], [8, 43], [8, 51], [-4, 51], [-4, 43])],
    },
    {
      id: 'USA',
      a2: 'US',
      name: 'United States of America',
      names: ['United States', 'U.S.A.'],
      label: [-97, 39],
      rings: [ring([-125, 25], [-67, 25], [-67, 49], [-125, 49], [-125, 25])],
    },
    {
      id: 'CIV',
      a2: 'CI',
      name: "Côte d'Ivoire",
      names: ['Ivory Coast'],
      label: [-5.5, 7.5],
      rings: [ring([-8, 4], [-3, 4], [-3, 10], [-8, 10], [-8, 4])],
    },
    {
      id: 'CHN',
      a2: 'CN',
      name: 'China',
      names: ["People's Republic of China"],
      label: [106, 32],
      rings: [ring([75, 20], [130, 20], [130, 50], [75, 50], [75, 20])],
    },
  ],
})

const PLACES = decodePlaces({
  v: 1,
  q: 100,
  source: 'test',
  places: [
    ['Paris', 0, 'FRA', 4886, 235, 11000000],
    ['São Paulo', 'Sao Paulo', 'BRA', -2355, -4663, 18800000],
    ['Hong Kong', 0, 'HKG', 2231, 11418, 7206000],
    ['St.  Petersburg', 'St. Petersburg', 'RUS', 5994, 3031, 4553000],
    ['Washington,  D.C.', 'Washington, D.C.', 'USA', 3890, -7701, 4338000],
    ['Zürich', 'Zurich', 'CHE', 4737, 854, 1100000],
    ['St. Petersburg', 0, 'USA', 2777, -8268, 800313],
    ['Paris', 0, 'USA', 3366, -9555, 25000],
  ],
})

describe('projections', () => {
  it('equal earth matches the published projection', () => {
    const [x0, y0] = project('equal-earth', 0, 0)
    expect(x0).toBeCloseTo(0, 9)
    expect(y0).toBeCloseTo(0, 9)
    // the edge of the map on the equator and the pole line (Šavrič et al., 2018)
    const xe = Math.abs(project('equal-earth', 180, 0)[0])
    const [, yp] = project('equal-earth', 0, 90)
    expect(xe).toBeCloseTo(2.70663, 4)
    expect(yp).toBeCloseTo(1.31737, 4)
    expect(xe / yp).toBeCloseTo(2.0546, 3)
    // symmetric about both axes
    const [x1, y1] = project('equal-earth', 40, 30)
    const [x2, y2] = project('equal-earth', -40, -30)
    expect(x2).toBeCloseTo(-x1, 9)
    expect(y2).toBeCloseTo(-y1, 9)
  })

  it('mercator is conformal and clamps the poles', () => {
    const [x, y] = project('mercator', 90, 0)
    expect(x).toBeCloseTo(Math.PI / 2, 9)
    expect(y).toBeCloseTo(0, 9)
    const [, y45] = project('mercator', 0, 45)
    expect(y45).toBeCloseTo(Math.log(Math.tan(Math.PI / 4 + Math.PI / 8)), 9)
    expect(project('mercator', 0, 90)[1]).toBeCloseTo(project('mercator', 0, 85)[1], 9)
    // a central meridian moves the map and wraps across the antimeridian
    expect(project('mercator', -170, 0, 170)[0]).toBeCloseTo((20 * Math.PI) / 180, 9)
  })
})

describe('lookup', () => {
  it('finds a place by name, accents and country', () => {
    expect(findPlace(PLACES, COUNTRIES, 'paris')).toMatchObject({
      name: 'Paris',
      country: 'FRA',
      lat: 48.86,
      lon: 2.35,
    })
    expect(findPlace(PLACES, COUNTRIES, 'Paris, United States')?.country).toBe('USA')
    expect(findPlace(PLACES, COUNTRIES, 'Paris, US')?.country).toBe('USA')
    expect(findPlace(PLACES, COUNTRIES, 'SAO PAULO')?.name).toBe('São Paulo')
    expect(findPlace(PLACES, COUNTRIES, '  zürich ')?.name).toBe('Zürich')
    // a country's own name gives its label point
    expect(findPlace(PLACES, COUNTRIES, 'Ivory Coast')).toMatchObject({
      name: "Côte d'Ivoire",
      lat: 7.5,
      lon: -5.5,
    })
    expect(findPlace(PLACES, COUNTRIES, 'Atlantis')).toBeUndefined()
  })

  it('finds a place by its usual name: Washington, Saint Petersburg, Hong Kong, China', () => {
    // the rows as Natural Earth spells them, double spaces included
    const dc = 'Washington,  D.C.'
    expect(findPlace(PLACES, COUNTRIES, 'Washington')?.name).toBe(dc)
    expect(findPlace(PLACES, COUNTRIES, 'Washington, US')?.name).toBe(dc)
    expect(findPlace(PLACES, COUNTRIES, 'Washington, D.C.')?.name).toBe(dc)
    expect(findPlace(PLACES, COUNTRIES, 'Saint Petersburg')).toMatchObject({
      name: 'St.  Petersburg',
      country: 'RUS',
    })
    expect(findPlace(PLACES, COUNTRIES, 'St Petersburg, US')?.country).toBe('USA')
    expect(findPlace(PLACES, COUNTRIES, 'Hong Kong, China')).toMatchObject({
      name: 'Hong Kong',
      country: 'HKG',
    })
    // China takes in Hong Kong and Macau, never another country's places
    expect(findPlace(PLACES, COUNTRIES, 'Paris, China')).toBeUndefined()
  })

  it('finds a country by id, code and its other names', () => {
    expect(findCountry(COUNTRIES, 'FRA')?.name).toBe('France')
    expect(findCountry(COUNTRIES, 'fr')?.id).toBe('FRA')
    expect(findCountry(COUNTRIES, 'usa')?.id).toBe('USA')
    expect(findCountry(COUNTRIES, 'U.S.A.')?.id).toBe('USA')
    expect(findCountry(COUNTRIES, 'united states')?.id).toBe('USA')
    expect(findCountry(COUNTRIES, 'cote divoire')?.id).toBe('CIV')
    expect(findCountry(COUNTRIES, 'Narnia')).toBeUndefined()
  })

  it('the land of no country is drawn but never found', () => {
    const [france, nobody] = decodeCountries({
      v: 1,
      q: 100,
      source: 'test',
      countries: [{ id: 'FRA', a2: 'FR', name: 'France', names: [], label: [2, 47], rings: [] }],
      land: [ring([77, 35], [78, 35], [78, 36], [77, 35])],
    })
    expect(france!.id).toBe('FRA')
    expect(nobody).toMatchObject({ id: '', name: '' })
    expect(nobody!.rings[0]).toHaveLength(4)
    expect(findCountry([france!, nobody!], '')).toBeUndefined()
  })

  it('decodes rings from their deltas', () => {
    expect(COUNTRIES[0]!.rings[0]![2]).toEqual([8, 51])
  })
})

describe('routes', () => {
  it('a great circle route bends towards the pole', () => {
    // New York to Madrid: the great circle runs north of both ends' latitudes
    const path = greatCircle([-74, 40.7], [-3.7, 40.4], 64)
    expect(path).toHaveLength(65)
    expect(path[0]![0]).toBeCloseTo(-74, 6)
    expect(path[64]![1]).toBeCloseTo(40.4, 6)
    expect(Math.max(...path.map((p) => p[1]))).toBeGreaterThan(46)
  })

  it('a route across the antimeridian is broken in two', () => {
    // Tokyo to San Francisco on a world map centred on Greenwich
    const path = greatCircle([139.7, 35.7], [-122.4, 37.8], 64)
    const parts = splitAtSeam(path, 0)
    expect(parts).toHaveLength(2)
    expect(parts[0]!.every(([lon]) => lon > 0)).toBe(true)
    expect(parts[1]!.every(([lon]) => lon < 0)).toBe(true)
    // centred on the Pacific it stays whole
    expect(splitAtSeam(path, 180)).toHaveLength(1)
  })
})
