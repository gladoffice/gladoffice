// SPDX-License-Identifier: Apache-2.0
// The geo pack's files decoded, and the offline lookup (docs/spec/map-element.md, 1 and 2).
import type { LonLat } from './projection'

interface Packed {
  v: 1
  q: number
  source: string
}
export interface CountriesFile extends Packed {
  countries: {
    id: string
    a2: string
    name: string
    names: string[]
    label: LonLat
    rings: number[][]
  }[]
  /** land of no country (Siachen), drawn as land, never looked up */
  land?: number[][]
}
export interface RegionsFile extends Packed {
  regions: { c: string; name: string; rings: number[][] }[]
}
export interface PlacesFile extends Packed {
  /** name, ASCII name or 0, country id, lat and lon in 1/q degrees, population */
  places: [string, string | 0, string, number, number, number][]
}

export interface GeoCountry {
  id: string
  a2: string
  name: string
  names: string[]
  label: LonLat
  rings: LonLat[][]
}
export interface GeoRegion {
  country: string
  name: string
  rings: LonLat[][]
}
export interface GeoPlace {
  name: string
  country: string
  lat: number
  lon: number
}
/** the places, each with its names normalised once */
export interface PlaceTable {
  q: number
  rows: PlacesFile['places']
  keys: string[][]
}

function rings(packed: number[][], q: number): LonLat[][] {
  return packed.map((flat) => {
    const out: LonLat[] = []
    let x = 0
    let y = 0
    for (let i = 0; i + 1 < flat.length; i += 2) {
      x += flat[i]!
      y += flat[i + 1]!
      out.push([x / q, y / q])
    }
    return out
  })
}

function checked<T extends Packed>(file: T): T {
  if (file?.v !== 1 || !(file.q > 0)) throw new Error('not a version 1 geo file')
  return file
}

/** the countries, then the land of no country as one without an id or a name */
export function decodeCountries(file: CountriesFile): GeoCountry[] {
  const { q, countries, land } = checked(file)
  const out = countries.map((c) => ({ ...c, rings: rings(c.rings, q) }))
  if (land?.length)
    out.push({ id: '', a2: '', name: '', names: [], label: [0, 0], rings: rings(land, q) })
  return out
}

export function decodeRegions(file: RegionsFile): GeoRegion[] {
  const { q, regions } = checked(file)
  return regions.map((r) => ({ country: r.c, name: r.name, rings: rings(r.rings, q) }))
}

export function decodePlaces(file: PlacesFile): PlaceTable {
  const { q, places } = checked(file)
  return {
    q,
    rows: places,
    // the part before a comma too: Natural Earth's only Washington is "Washington, D.C."
    keys: places.map(([name, ascii]) => [
      ...new Set(
        [name, ...(ascii ? [ascii] : [])].flatMap((n) => [
          normalizeName(n),
          normalizeName(n.split(',')[0]!),
        ]),
      ),
    ]),
  }
}

/** case, accents, punctuation and extra spaces left out; "St" read as "Saint" */
export function normalizeName(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<=^| )st(?= |$)/g, 'saint')
}

/** places Natural Earth keeps as countries of their own that "…, China" also takes */
const WITHIN: Record<string, string> = { HKG: 'CHN', MAC: 'CHN' }

export function findCountry(countries: GeoCountry[], query: string): GeoCountry | undefined {
  const key = normalizeName(query)
  if (!key) return undefined
  return countries.find(
    (c) =>
      (c.id !== '' && normalizeName(c.id) === key) ||
      (c.a2 && normalizeName(c.a2) === key) ||
      [c.name, ...c.names].some((name) => normalizeName(name) === key),
  )
}

/**
 * The most populous place called `query` ("Paris"; "Paris, France" narrows to a country),
 * else a country of that name at its label point.
 */
export function findPlace(
  places: PlaceTable,
  countries: GeoCountry[],
  query: string,
): GeoPlace | undefined {
  const comma = query.lastIndexOf(',')
  const within = comma > 0 ? findCountry(countries, query.slice(comma + 1)) : undefined
  const key = normalizeName(within ? query.slice(0, comma) : query)
  if (!key) return undefined
  const at = places.rows.findIndex(
    (row, i) =>
      places.keys[i]!.includes(key) &&
      (!within || row[2] === within.id || WITHIN[row[2]] === within.id),
  )
  if (at >= 0) {
    const [name, , country, lat, lon] = places.rows[at]!
    return { name, country, lat: lat / places.q, lon: lon / places.q }
  }
  const country = within ? undefined : findCountry(countries, query)
  return (
    country && {
      name: country.name,
      country: country.id,
      lat: country.label[1],
      lon: country.label[0],
    }
  )
}
