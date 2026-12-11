// SPDX-License-Identifier: Apache-2.0
// The geo data a batch's map ops need, loaded before it (docs/spec/map-element.md, 5): the
// app reads the served `geo/` folder, the CLI the checkout's. Each file is read once per reader.
import {
  decodeCountries,
  decodePlaces,
  decodeRegions,
  type CountriesFile,
  type PlacesFile,
  type RegionsFile,
} from '@gladoffice/geo'
import type { GeoFile } from '@gladoffice/geo/files'
import type { ArtboardDocument } from '../types'
import { hasMapOps, needsStates } from './map-ops'
import type { GeoData } from '../map/build'

export type GeoReader = (file: GeoFile) => Promise<unknown>

const loaded = new WeakMap<GeoReader, Map<GeoFile, Promise<unknown>>>()

function once<T>(read: GeoReader, file: GeoFile, decode: (json: never) => T): Promise<T> {
  let files = loaded.get(read)
  if (!files) loaded.set(read, (files = new Map()))
  let hit = files.get(file)
  if (!hit) {
    hit = read(file).then((json) => decode(json as never))
    // a failed read is tried again next time
    hit.catch(() => files.delete(file))
    files.set(file, hit)
  }
  return hit as Promise<T>
}

/** the data for a map with or without its states */
export async function loadGeo(read: GeoReader, states = false): Promise<GeoData> {
  const [countries, places, regions] = await Promise.all([
    once(read, 'countries.json', (j: CountriesFile) => decodeCountries(j)),
    once(read, 'places.json', (j: PlacesFile) => decodePlaces(j)),
    states ? once(read, 'admin1.json', (j: RegionsFile) => decodeRegions(j)) : undefined,
  ])
  return { countries, places, ...(regions ? { regions } : {}) }
}

/** the data a batch's map ops need, or undefined without map ops; a failed load is undefined too */
export async function mapContext(
  ops: unknown[],
  doc: ArtboardDocument,
  read: GeoReader,
): Promise<{ geo?: GeoData }> {
  if (!hasMapOps(ops)) return {}
  try {
    return { geo: await loadGeo(read, needsStates(doc, ops)) }
  } catch {
    return {}
  }
}

/** the app's reader: the served files, by fetch from our own domain */
export const fetchGeo: GeoReader = async (file) => {
  const { geoFileUrl } = await import('@gladoffice/geo/files')
  const response = await fetch(geoFileUrl(file))
  if (!response.ok) throw new Error(`${file}: ${response.status}`)
  return response.json()
}
