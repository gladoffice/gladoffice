// SPDX-License-Identifier: Apache-2.0
/**
 * The map ops of the design catalog (docs/spec/map-element.md, 5): add a map, set its
 * region, look a place up offline, add and style routes, highlight countries, fill them by
 * value, move the camera (section 7). The editor's map
 * panel runs the same ops. The host loads the data before the batch (`mapContext`).
 */
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { findCountry, findPlace } from '@gladoffice/geo'
import type { ArtboardDocument, GroupElement, MapRegion, MapSpec } from '../types'
import {
  MAX_CAMERA_STOPS,
  MAP_COLOR_KEYS,
  MAP_DELAY_MS,
  MAP_PROJECTIONS,
  MAP_STEP_MS,
  MAP_VALUE_MAX,
  MAP_VEHICLES,
  MAP_ZOOM_MAX,
  type MapCameraStop,
  type MapRoute,
} from '../types-map'
import { EASING_IDS, STEPPED_FPS } from '../animation/easing'
import { clearRouteTiming, newMap, rebuildMap, type GeoData } from '../map/build'
import { cameraEnd } from '../map/camera'
import { pageHeight } from '../utils/pages'
import {
  boxFields,
  color,
  element,
  elementId,
  locate,
  pageIndex,
  pageRef,
  stackIndex,
  type OpContext,
  type OpRecord,
} from './op-common'

const region = z
  .union([
    z.literal('world'),
    z.string().min(1).describe('a country, by name or code ("France", "FRA", "fr")'),
    z
      .tuple([
        z.number().min(-180).max(180),
        z.number().min(-85).max(85),
        z.number().min(-180).max(180),
        z.number().min(-85).max(85),
      ])
      .describe('a box in degrees: [west, south, east, north]'),
  ])
  .describe('"world", a country, or [west, south, east, north]')
const projection = z
  .enum(MAP_PROJECTIONS)
  .describe('equal-earth (the world default) or mercator (a country or box default)')
const placeName = z.string().min(1).max(120)
const routeStyle = {
  color: color.nullable().optional().describe("the route's own colour (its arrow and vehicle too)"),
  width: z.number().min(0.5).max(40).nullable().optional().describe('px'),
  dash: z.enum(['dashed', 'dotted']).nullable().optional(),
  arrow: z.boolean().nullable().optional().describe('an arrowhead at its end'),
  duration: z
    .number()
    .min(300)
    .max(MAP_STEP_MS)
    .nullable()
    .optional()
    .describe('ms it takes to draw'),
  delay: z
    .number()
    .min(0)
    .max(MAP_DELAY_MS)
    .nullable()
    .optional()
    .describe('ms after the step before it starts'),
  vehicle: z
    .enum(MAP_VEHICLES)
    .nullable()
    .optional()
    .describe('an icon that rides the route as it draws'),
}
const target = region.describe(
  '"world", a country or a place (a name; a country first), or [west, south, east, north]',
)
const zoom = z
  .number()
  .min(1)
  .max(MAP_ZOOM_MAX)
  .optional()
  .describe(`times, 1-${MAP_ZOOM_MAX} (a place: 6)`)
// on-twos and on-threes step a whole step's time, not a move inside the camera's keyframes
type CameraEasing = Exclude<(typeof EASING_IDS)[number], keyof typeof STEPPED_FPS>
const cameraEasings = EASING_IDS.filter((e) => !Object.hasOwn(STEPPED_FPS, e)) as [
  CameraEasing,
  ...CameraEasing[],
]

export const MAP_OP_SCHEMAS = {
  addMap: z
    .object({
      op: z.literal('addMap'),
      page: pageRef,
      region: region.optional().describe('default "world"'),
      projection: projection.optional(),
      id: z.string().optional(),
      ...boxFields,
      index: stackIndex,
    })
    .describe(
      'Add a map (a group of water, land and its places, routes and highlights, drawn from offline Natural Earth data), 80% of the page and centred unless x/y/width are given; its height follows the region. Returns the new id',
    ),
  setMap: z
    .object({
      op: z.literal('setMap'),
      id: elementId,
      region: region.optional(),
      projection: projection.optional(),
      states: z.boolean().optional().describe("draw the states' and provinces' borders"),
      colors: z
        .partialRecord(z.enum(MAP_COLOR_KEYS), color.nullable())
        .optional()
        .describe("the map's colours; null goes back to the theme's"),
    })
    .describe(
      "Change a map's region, projection, states' borders or colours (its parts are rebuilt)",
    ),
  addMapPlace: z
    .object({
      op: z.literal('addMapPlace'),
      id: elementId,
      name: placeName.describe(
        'a city or country, looked up offline ("Paris", "Paris, US", "Japan"); with lat and lon, only its label',
      ),
      lat: z.number().min(-90).max(90).optional().describe('degrees'),
      lon: z.number().min(-180).max(180).optional().describe('degrees'),
    })
    .describe('Add a place to a map: a marker and its label that pop in; returns the place found'),
  removeMapPlace: z
    .object({ op: z.literal('removeMapPlace'), id: elementId, name: placeName })
    .describe('Remove a place from a map, with its routes'),
  addMapRoute: z
    .object({
      op: z.literal('addMapRoute'),
      id: elementId,
      from: placeName.describe("a place's name; looked up and added when the map has none"),
      to: placeName,
      path: z
        .enum(['great-circle', 'straight'])
        .optional()
        .describe('default great-circle; straight is straight on the map'),
      ...routeStyle,
    })
    .describe(
      'Add a route that draws itself from one place to another; its end pops when it arrives',
    ),
  setMapRoute: z
    .object({
      op: z.literal('setMapRoute'),
      id: elementId,
      from: placeName,
      to: placeName,
      ...routeStyle,
    })
    .describe("Change a route's colour, width, dashes, arrow, timing or vehicle (null: the map's)"),
  setMapCamera: z
    .object({ op: z.literal('setMapCamera'), id: elementId, view: target.nullable(), zoom })
    .describe("Set the map's starting view, keeping its moves; view null removes the camera"),
  addMapCameraMove: z
    .object({
      op: z.literal('addMapCameraMove'),
      id: elementId,
      view: target,
      zoom,
      at: z
        .number()
        .min(0)
        .max(MAP_STEP_MS)
        .optional()
        .describe(`ms on the map clock it starts; the last move ends by ${MAP_STEP_MS}`),
      duration: z.number().min(100).max(MAP_STEP_MS).optional().describe('ms, default 2000'),
      easing: z.enum(cameraEasings).optional().describe('default glide'),
    })
    .describe(
      'Fly the map: the camera zooms and pans to a country, place or box (world → country → city)',
    ),
  setMapValues: z
    .object({
      op: z.literal('setMapValues'),
      id: elementId,
      values: z
        .record(z.string().min(1), z.number().min(-MAP_VALUE_MAX).max(MAP_VALUE_MAX).nullable())
        .nullable()
        .describe('country names or codes to numbers; a null value removes one, null all'),
    })
    .describe('Fill countries by value on a colour scale from the theme, with a legend'),
  removeMapRoute: z
    .object({ op: z.literal('removeMapRoute'), id: elementId, from: placeName, to: placeName })
    .describe('Remove a route from a map'),
  highlightCountries: z
    .object({
      op: z.literal('highlightCountries'),
      id: elementId,
      countries: z.array(z.string().min(1)).min(1).describe('names or codes'),
      on: z.boolean().optional().describe('false: no longer highlighted (default true)'),
    })
    .describe('Fill countries of a map with its highlight colour; they fade in'),
} as const

export type MapOp = {
  [K in keyof typeof MAP_OP_SCHEMAS]: z.infer<(typeof MAP_OP_SCHEMAS)[K]>
}[keyof typeof MAP_OP_SCHEMAS]
export const MAP_OPS = Object.keys(MAP_OP_SCHEMAS) as (keyof typeof MAP_OP_SCHEMAS)[]

/** A name the map data lacks, or a place the map has already: the panel says it in its own words. */
export class MapNameError extends OpError {
  constructor(
    message: string,
    readonly kind: 'unknown' | 'repeated',
    readonly name: string,
  ) {
    super(message)
  }
}

const country = (geo: GeoData, name: string) => {
  const found = findCountry(geo.countries, name)
  if (!found) throw new MapNameError(`No country called "${name}" in the map data`, 'unknown', name)
  return found
}

function regionOf(geo: GeoData, value: z.infer<typeof region>): MapRegion {
  if (value === 'world') return 'world'
  if (typeof value === 'string') return { country: country(geo, value).id }
  return { bbox: value }
}

/** a camera stop's view: a country before a place of that name */
function cameraView(geo: GeoData, value: z.infer<typeof region>, zoom = 6): MapCameraStop['view'] {
  if (typeof value !== 'string' || value === 'world') return regionOf(geo, value)
  const found = findCountry(geo.countries, value)
  if (found) return { country: found.id }
  const { lat, lon } = lookUp(geo, value)
  return { lat, lon, zoom }
}

const STYLE_KEYS = ['color', 'width', 'dash', 'arrow', 'duration', 'delay', 'vehicle'] as const

/** a route's own style fields from an op: null (or arrow false) clears one */
function styleRoute(route: MapRoute, op: Partial<Record<(typeof STYLE_KEYS)[number], unknown>>) {
  for (const key of STYLE_KEYS) {
    const value = op[key]
    if (value === undefined) continue
    if (value === null || value === false) delete route[key]
    else Object.assign(route, { [key]: value })
  }
  return route
}

function mapOf(doc: ArtboardDocument, id: string): GroupElement & { map: MapSpec } {
  const { el } = element(doc, id)
  if (el.type !== 'group' || !el.map) throw new OpError(`"${id}" is a ${el.type}, not a map`)
  return el as GroupElement & { map: MapSpec }
}

function lookUp(geo: GeoData, name: string) {
  const found = findPlace(geo.places, geo.countries, name)
  if (!found)
    throw new MapNameError(
      `No place called "${name}" in the map data; give lat and lon`,
      'unknown',
      name,
    )
  return { name: found.name, lat: found.lat, lon: found.lon }
}

/** the place named on the map, else looked up and added */
function placeOn(map: MapSpec, geo: GeoData, name: string) {
  const own = map.places?.find((p) => p.name === name)
  if (own) return own
  const found = lookUp(geo, name)
  const same = map.places?.find((p) => p.name === found.name)
  if (same) return same
  ;(map.places ??= []).push(found)
  return found
}

/** a warning when the map's box reaches off its page (only a map placed on the page itself) */
function offPage(doc: ArtboardDocument, map: GroupElement): { warnings?: string[] } {
  const at = locate(doc, map.id)
  if (!at || at.list !== at.page.elements) return {}
  const h = pageHeight(doc, at.page)
  const { x, y, width, height } = map
  if (x >= -1 && y >= -1 && x + width <= doc.width + 1 && y + height <= h + 1) return {}
  // a map that covers the whole page bleeds on purpose (the Journey template's)
  if (x <= 1 && y <= 1 && x + width >= doc.width - 1 && y + height >= h - 1) return {}
  return {
    warnings: [
      `the map ${map.id} reaches off the page (x ${x}, y ${y}, ${width}×${height} on a ${doc.width}×${h} page); move or resize it`,
    ],
  }
}

export function applyMapOp(doc: ArtboardDocument, op: MapOp, context: OpContext): OpRecord {
  const geo = context.geo
  if (!geo) throw new OpError('The map data could not be loaded; maps cannot be changed here')
  if (op.op === 'addMap') {
    const at = pageIndex(doc, op.page)
    const page = doc.pages[at]!
    if (op.id !== undefined && locate(doc, op.id))
      throw new OpError(`element id "${op.id}" is already used`)
    const spec: MapSpec = { region: regionOf(geo, op.region ?? 'world') }
    if (op.projection) spec.projection = op.projection
    const el = newMap(doc, geo, spec, { width: doc.width, height: pageHeight(doc, page) }, op)
    if (op.id !== undefined) el.id = op.id
    page.elements.splice(Math.min(op.index ?? page.elements.length, page.elements.length), 0, el)
    return { op: op.op, page: page.id, created: el.id, ...offPage(doc, el) }
  }
  const group = mapOf(doc, op.id)
  const map = group.map
  const before = JSON.stringify(map)
  let timingChanged = false
  let found: { name: string; lat: number; lon: number } | undefined
  switch (op.op) {
    case 'setMap': {
      if (op.region !== undefined) map.region = regionOf(geo, op.region)
      if (op.projection) map.projection = op.projection
      if (op.states === true) map.states = true
      else if (op.states === false) delete map.states
      for (const [key, value] of Object.entries(op.colors ?? {})) {
        const colors = (map.colors ??= {})
        if (value === null) delete colors[key as keyof typeof colors]
        else colors[key as keyof typeof colors] = value
      }
      if (map.colors && !Object.keys(map.colors).length) delete map.colors
      if (map.states && !geo.regions)
        throw new OpError('The states and provinces could not be loaded')
      break
    }
    case 'addMapPlace': {
      if ((op.lat === undefined) !== (op.lon === undefined))
        throw new OpError('give lat and lon together, or neither to look the name up')
      const repeated = (name: string) =>
        new MapNameError(`the map has a place called "${name}" already`, 'repeated', name)
      if (map.places?.some((p) => p.name === op.name)) throw repeated(op.name)
      found =
        op.lat !== undefined ? { name: op.name, lat: op.lat, lon: op.lon! } : lookUp(geo, op.name)
      if (map.places?.some((p) => p.name === found!.name)) throw repeated(found.name)
      ;(map.places ??= []).push(found)
      break
    }
    case 'removeMapPlace': {
      const at = map.places?.findIndex((p) => p.name === op.name) ?? -1
      if (at < 0) throw new OpError(`the map has no place called "${op.name}"`)
      map.places!.splice(at, 1)
      map.routes = map.routes?.filter((r) => r.from !== op.name && r.to !== op.name)
      if (!map.places!.length) delete map.places
      if (!map.routes?.length) delete map.routes
      break
    }
    case 'addMapRoute': {
      const from = placeOn(map, geo, op.from).name
      const to = placeOn(map, geo, op.to).name
      if (from === to) throw new OpError('a route needs two different places')
      if (map.routes?.some((r) => r.from === from && r.to === to))
        throw new OpError(`the map has a route from "${from}" to "${to}" already`)
      const route: MapRoute = { from, to, ...(op.path === 'straight' ? { path: 'straight' } : {}) }
      ;(map.routes ??= []).push(styleRoute(route, op))
      break
    }
    case 'setMapRoute': {
      const route = map.routes?.find((r) => r.from === op.from && r.to === op.to)
      if (!route) throw new OpError(`the map has no route from "${op.from}" to "${op.to}"`)
      // null gives the map's own back, also over a time set in the Animate panel
      const cleared = (['duration', 'delay'] as const).filter((key) => op[key] === null)
      timingChanged = clearRouteTiming(group, route, cleared)
      styleRoute(route, op)
      break
    }
    case 'setMapCamera': {
      if (op.view === null) delete map.camera
      else (map.camera ??= [{ view: 'world' }])[0] = { view: cameraView(geo, op.view, op.zoom) }
      break
    }
    case 'addMapCameraMove': {
      const { op: _, id: __, view, zoom, ...timing } = op
      if ((map.camera?.length ?? 1) >= MAX_CAMERA_STOPS)
        throw new OpError(`a map's camera has at most ${MAX_CAMERA_STOPS} stops`)
      const end = cameraEnd([...(map.camera ?? [{ view: 'world' }]), { view: 'world', ...timing }])
      if (end > MAP_STEP_MS)
        throw new OpError(
          `the camera's moves end by ${MAP_STEP_MS} ms, the longest a step runs; this move would end at ${end} ms (give a shorter duration or an earlier at)`,
        )
      ;(map.camera ??= [{ view: 'world' }]).push({ view: cameraView(geo, view, zoom), ...timing })
      break
    }
    case 'setMapValues': {
      const values = op.values === null ? {} : { ...map.values }
      for (const [name, value] of Object.entries(op.values ?? {})) {
        const id = country(geo, name).id
        if (value === null) delete values[id]
        else values[id] = value
      }
      if (Object.keys(values).length) map.values = values
      else delete map.values
      break
    }
    case 'removeMapRoute': {
      const at = map.routes?.findIndex((r) => r.from === op.from && r.to === op.to) ?? -1
      if (at < 0) throw new OpError(`the map has no route from "${op.from}" to "${op.to}"`)
      map.routes!.splice(at, 1)
      if (!map.routes!.length) delete map.routes
      break
    }
    case 'highlightCountries': {
      const ids = op.countries.map((name) => country(geo, name).id)
      const set = new Set(map.highlights)
      for (const id of ids) {
        if (op.on === false) set.delete(id)
        else set.add(id)
      }
      if (set.size) map.highlights = [...set]
      else delete map.highlights
      break
    }
  }
  if (timingChanged || JSON.stringify(map) !== before) rebuildMap(doc, group, geo)
  return { op: op.op, id: group.id, ...(found ? { place: found } : {}), ...offPage(doc, group) }
}

/** whether a batch has a map op (the host then loads the data first) */
export const hasMapOps = (ops: unknown[]): boolean =>
  ops.some((op) => (MAP_OPS as string[]).includes((op as { op?: unknown })?.op as string))

/** whether the batch needs the states: a map of the document with them, or an op turning them on */
export function needsStates(doc: ArtboardDocument, ops: unknown[]): boolean {
  if (ops.some((op) => (op as { states?: unknown })?.states === true)) return true
  return ops.some((op) => {
    const id = (op as { id?: unknown })?.id
    const el = typeof id === 'string' ? locate(doc, id)?.el : undefined
    return el?.type === 'group' && !!el.map?.states
  })
}
