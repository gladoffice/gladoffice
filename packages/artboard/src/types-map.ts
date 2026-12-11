// SPDX-License-Identifier: Apache-2.0
// A map's own record (types.ts re-exports it): a group whose parts are rebuilt from it
// (docs/spec/map-element.md, 3).

export const MAP_PROJECTIONS = ['equal-earth', 'mercator'] as const
export type MapProjection = (typeof MAP_PROJECTIONS)[number]
export const MAP_COLOR_KEYS = [
  'water',
  'land',
  'border',
  'highlight',
  'route',
  'marker',
  'label',
] as const
export type MapColorKey = (typeof MAP_COLOR_KEYS)[number]

/** the world, a country by its id, or a box in degrees [west, south, east, north] */
export type MapRegion = 'world' | { country: string } | { bbox: [number, number, number, number] }

export interface MapPlace {
  /** unique on its map */
  name: string
  lat: number
  lon: number
}

/** between two places of the map, by name */
export interface MapRoute {
  from: string
  to: string
  /** absent: along the great circle */
  path?: 'straight'
}

export interface MapSpec {
  region: MapRegion
  /** absent: equal-earth for the world, mercator otherwise */
  projection?: MapProjection
  places?: MapPlace[]
  routes?: MapRoute[]
  /** country ids, filled with the highlight colour */
  highlights?: string[]
  /** the states' and provinces' borders over the land */
  states?: true
  /** absent: from the document's theme */
  colors?: Partial<Record<MapColorKey, string>>
}

export interface MapGroup {
  /** a map: its parts are rebuilt from this (docs/spec/map-element.md) */
  map?: MapSpec
}
