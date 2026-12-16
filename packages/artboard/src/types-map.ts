// SPDX-License-Identifier: Apache-2.0
// A map's own record (types.ts re-exports it): a group whose parts are rebuilt from it
// (docs/spec/map-element.md, 3).
import type { EASING_IDS } from './animation/easing'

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

/** the Lucide icons a route's vehicle may be (docs/spec/map-element.md, 7) */
export const MAP_VEHICLES = ['plane', 'rocket', 'car', 'ship'] as const
export type MapVehicle = (typeof MAP_VEHICLES)[number]

/** between two places of the map, by name; absent styles: the map's own */
export interface MapRoute {
  from: string
  to: string
  /** absent: along the great circle */
  path?: 'straight'
  color?: string
  /** px */
  width?: number
  dash?: 'dashed' | 'dotted'
  arrow?: true
  /** ms: the route-draw's length, and its delay after the step before it starts */
  duration?: number
  delay?: number
  vehicle?: MapVehicle
}

/** at most this many camera stops: each move takes at least three of the 64 keyframes */
export const MAX_CAMERA_STOPS = 16

/**
 * The longest a step runs and the longest it waits, in ms: the document check's limits for
 * every animation (template-rules/validate-rules.mjs), so `design apply` keeps what a map
 * op makes. The camera is one step: its last move ends by `MAP_STEP_MS`.
 */
export const MAP_STEP_MS = 20000
export const MAP_DELAY_MS = 10000
/** the largest camera zoom: a keyframe's scale stops at 100 (animation/effects/keyframes.ts) */
export const MAP_ZOOM_MAX = 100
/** the largest value magnitude the reader keeps (map/glad.ts) */
export const MAP_VALUE_MAX = 1e15

/** the first stop is the view at the start, each later one a move (map-element.md, 7) */
export interface MapCameraStop {
  /** a region ('world': the whole map) or a point with a zoom (2: half the map's width) */
  view: MapRegion | { lat: number; lon: number; zoom: number }
  /** a move's start, ms on the map's clock */
  at?: number
  duration?: number
  easing?: (typeof EASING_IDS)[number]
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
  camera?: MapCameraStop[]
  /** a number per country id: filled on a scale, with a legend */
  values?: Record<string, number>
}

export interface MapGroup {
  /** a map: its parts are rebuilt from this (docs/spec/map-element.md) */
  map?: MapSpec
}
