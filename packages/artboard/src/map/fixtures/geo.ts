// SPDX-License-Identifier: Apache-2.0
// A small stand-in for the geo pack, for the map tests: rough boxes, real names.
import { decodeCountries, decodePlaces, decodeRegions } from '@gladoffice/geo'
import type { GeoData } from '../build'

const ring = (...pts: [number, number][]) =>
  pts.flatMap(([x, y], i) =>
    i
      ? [Math.round((x - pts[i - 1]![0]) * 100), Math.round((y - pts[i - 1]![1]) * 100)]
      : [x * 100, y * 100],
  )
const box = (w: number, s: number, e: number, n: number) =>
  ring([w, s], [e, s], [e, n], [w, n], [w, s])

export const GEO: GeoData = {
  countries: decodeCountries({
    v: 1,
    q: 100,
    source: 'test',
    countries: [
      {
        id: 'FRA',
        a2: 'FR',
        name: 'France',
        names: [],
        label: [2.4, 46.7],
        rings: [box(-4, 43, 8, 51)],
      },
      {
        id: 'ITA',
        a2: 'IT',
        name: 'Italy',
        names: [],
        label: [12.5, 42.8],
        rings: [box(7, 37, 18, 47)],
      },
      {
        id: 'BRA',
        a2: 'BR',
        name: 'Brazil',
        names: [],
        label: [-50, -10],
        rings: [box(-73, -33, -35, 5)],
      },
    ],
  }),
  places: decodePlaces({
    v: 1,
    q: 100,
    source: 'test',
    places: [
      ['Paris', 0, 'FRA', 4886, 235, 11000000],
      ['Rome', 0, 'ITA', 4190, 1250, 3300000],
      ['Lyon', 0, 'FRA', 4576, 484, 1400000],
    ],
  }),
  regions: decodeRegions({
    v: 1,
    q: 100,
    source: 'test',
    regions: [
      { c: 'FRA', name: 'North', rings: [box(-4, 47, 8, 51)] },
      { c: 'FRA', name: 'South', rings: [box(-4, 43, 8, 47)] },
    ],
  }),
}
