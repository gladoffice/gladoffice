// SPDX-License-Identifier: Apache-2.0
// A map's parts rebuilt from its spec and the geo data (docs/spec/map-element.md, 3).
import {
  greatCircle,
  project,
  simplify,
  splitAtSeam,
  worldEdge,
  wrapLon,
  type GeoCountry,
  type GeoRegion,
  type LonLat,
  type PlaceTable,
} from '@gladoffice/geo'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  GroupElement,
  MapColorKey,
  MapProjection,
  MapSpec,
  ShapeElement,
} from '../types'
import { createShape, createText } from '../utils/factory'
import { themeOf } from '../utils/theme'
import { mixColors } from '../utils/color'
import { uid } from '../utils/id'

/** what a map op or the panel needs of the geo pack (`mapContext`) */
export interface GeoData {
  countries: GeoCountry[]
  places: PlaceTable
  /** only for a map with its states */
  regions?: GeoRegion[]
}

type Pt = [number, number]
interface View {
  projection: MapProjection
  lon0: number
  /** projected bounds, y to the north */
  x0: number
  y0: number
  x1: number
  y1: number
}

export const projectionOf = (spec: MapSpec): MapProjection =>
  spec.projection ?? (spec.region === 'world' ? 'equal-earth' : 'mercator')

/** the middle and span of longitudes, taken across the antimeridian when that is narrower */
function lonSpan(lons: number[]): { mid: number; west: number; east: number } {
  const plain = [Math.min(...lons), Math.max(...lons)] as const
  const shifted = lons.map((l) => (l < 0 ? l + 360 : l))
  const across = [Math.min(...shifted), Math.max(...shifted)] as const
  const [west, east] = across[1] - across[0] < plain[1] - plain[0] ? across : plain
  return { mid: wrapLon((west + east) / 2), west, east }
}

/**
 * the rings a country's view frames: those near its largest ring, so France's view is
 * Europe's France, not its overseas regions as well
 */
function mainland(rings: LonLat[][]): LonLat[][] {
  const boxes = rings.map((ring) => {
    const { west, east } = lonSpan(ring.map((p) => p[0]))
    const lats = ring.map((p) => p[1])
    const [south, north] = [Math.min(...lats), Math.max(...lats)]
    return {
      lon: (west + east) / 2,
      lat: (south + north) / 2,
      size: (east - west) * (north - south),
      span: Math.max(east - west, north - south),
    }
  })
  const big = boxes.reduce((a, b) => (b.size > a.size ? b : a))
  const reach = Math.max(15, big.span)
  return rings.filter((_, i) => {
    const b = boxes[i]!
    const dlon = Math.abs(wrapLon(b.lon - big.lon))
    return Math.hypot(dlon, b.lat - big.lat) <= reach
  })
}

export function viewOf(spec: MapSpec, countries: GeoCountry[]): View {
  const projection = projectionOf(spec)
  const region = spec.region
  let points: LonLat[]
  let lon0 = 0
  let pad = 0.08
  if (region === 'world') {
    pad = 0.01
    points =
      projection === 'mercator'
        ? [
            [-180, -58],
            [180, 84],
          ]
        : worldEdge(0)
  } else if ('country' in region) {
    const country = countries.find((c) => c.id === region.country)
    points = country ? mainland(country.rings).flat() : [[0, 0]]
    lon0 = lonSpan(points.map((p) => p[0])).mid
  } else {
    const [w, s, e, n] = region.bbox
    const east = e < w ? e + 360 : e
    lon0 = wrapLon((w + east) / 2)
    pad = 0
    points = []
    for (let i = 0; i <= 16; i++) {
      const lon = w + ((east - w) * i) / 16
      points.push([lon, s], [lon, n])
    }
  }
  const xy = points.map(([lon, lat]) => project(projection, lon, lat, lon0))
  let x0 = Math.min(...xy.map((p) => p[0]))
  let x1 = Math.max(...xy.map((p) => p[0]))
  let y0 = Math.min(...xy.map((p) => p[1]))
  let y1 = Math.max(...xy.map((p) => p[1]))
  const px = Math.max(x1 - x0, 1e-3) * pad
  const py = Math.max(y1 - y0, 1e-3) * pad
  x0 -= px
  x1 += px
  y0 -= py
  y1 += py
  return { projection, lon0, x0, y0, x1, y1 }
}

export const aspectOf = (v: View) => (v.x1 - v.x0) / (v.y1 - v.y0)

/** Sutherland–Hodgman against the box [0, w] × [0, h] */
function clipRing(ring: Pt[], w: number, h: number): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= 0, (a, b) => cut(a, b, a[0] / (a[0] - b[0]))],
    [(p) => p[0] <= w, (a, b) => cut(a, b, (a[0] - w) / (a[0] - b[0]))],
    [(p) => p[1] >= 0, (a, b) => cut(a, b, a[1] / (a[1] - b[1]))],
    [(p) => p[1] <= h, (a, b) => cut(a, b, (a[1] - h) / (a[1] - b[1]))],
  ]
  let out = ring
  for (const [inside, cross] of edges) {
    const input = out
    out = []
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]!
      const prev = input[(i + input.length - 1) % input.length]!
      if (inside(cur)) {
        if (!inside(prev)) out.push(cross(prev, cur))
        out.push(cur)
      } else if (inside(prev)) out.push(cross(prev, cur))
    }
    if (!out.length) break
  }
  return out
}
const cut = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

interface Frame {
  view: View
  w: number
  h: number
  /** px: lon/lat to the map's box */
  px(p: LonLat): Pt
  tolerance: number
}

function frameOf(spec: MapSpec, countries: GeoCountry[], w: number, h: number): Frame {
  const view = viewOf(spec, countries)
  return {
    view,
    w,
    h,
    px: ([lon, lat]) => {
      const [x, y] = project(view.projection, lon, lat, view.lon0)
      return [((x - view.x0) / (view.x1 - view.x0)) * w, ((view.y1 - y) / (view.y1 - view.y0)) * h]
    },
    tolerance: Math.max(w, h) / 1600,
  }
}

/** rings as px polygons in the box: seam-crossing rings left out, clipped, simplified */
function polygons(f: Frame, rings: LonLat[][]): Pt[][] {
  const out: Pt[][] = []
  for (const ring of rings) {
    if (splitAtSeam(ring, f.view.lon0).length > 1) continue
    const px = simplify(clipRing(ring.map(f.px), f.w, f.h), f.tolerance)
    if (px.length < 3) continue
    const xs = px.map((p) => p[0])
    const ys = px.map((p) => p[1])
    if (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) < 1.5) continue
    out.push(px)
  }
  return out
}

const n2 = (v: number) => String(Math.round(v * 100) / 100)

/** a path in the 0–100 box of `box` (the shapes' own box, stretched over the part) */
function pathIn(lines: Pt[][], box: Box, close: boolean): string {
  return lines
    .map(
      (line) =>
        line
          .map(
            ([x, y], i) =>
              `${i ? 'L' : 'M'}${n2(((x - box.x) / box.width) * 100)} ${n2(((y - box.y) / box.height) * 100)}`,
          )
          .join('') + (close ? 'Z' : ''),
    )
    .join('')
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}
function boxOf(lines: Pt[][], min = 2): Box {
  const pts = lines.flat()
  const x0 = Math.min(...pts.map((p) => p[0]))
  const y0 = Math.min(...pts.map((p) => p[1]))
  const width = Math.max(min, Math.max(...pts.map((p) => p[0])) - x0)
  const height = Math.max(min, Math.max(...pts.map((p) => p[1])) - y0)
  return {
    x: x0 - (width === min ? min / 2 : 0),
    y: y0 - (height === min ? min / 2 : 0),
    width,
    height,
  }
}

const round = (box: Box): Box => ({
  x: Math.round(box.x * 100) / 100,
  y: Math.round(box.y * 100) / 100,
  width: Math.round(box.width * 100) / 100,
  height: Math.round(box.height * 100) / 100,
})

/** the map's colours: the spec's own, else from the document's theme */
export function mapColors(doc: Pick<ArtboardDocument, 'theme'>, spec: MapSpec) {
  const c = themeOf(doc).colors
  const theme: Record<MapColorKey, string> = {
    water: mixColors(c.accent1, c.lt1, 0.82),
    land: c.lt1,
    border: mixColors(c.dk2, c.lt1, 0.55),
    highlight: c.accent1,
    route: c.accent2,
    marker: c.accent2,
    label: c.dk1,
  }
  return { ...theme, ...spec.colors }
}

/** the place a route end names */
const placeOf = (spec: MapSpec, name: string) => spec.places?.find((p) => p.name === name)

export const routeName = (r: { from: string; to: string }) => `Route: ${r.from} → ${r.to}`

function routeLines(f: Frame, spec: MapSpec, r: NonNullable<MapSpec['routes']>[number]): Pt[][] {
  const a = placeOf(spec, r.from)
  const b = placeOf(spec, r.to)
  if (!a || !b) return []
  const line: LonLat[] = r.path
    ? [
        [a.lon, a.lat],
        [b.lon, b.lat],
      ]
    : greatCircle([a.lon, a.lat], [b.lon, b.lat], 64)
  return splitAtSeam(line, f.view.lon0).map((part) => part.map(f.px))
}

const step = (
  effect: ElementAnimation['effect'],
  duration: number,
  more: Partial<ElementAnimation> = {},
): ElementAnimation => ({ effect, duration, delay: 0, trigger: 'auto', order: 0, ...more })

/**
 * Rebuilds `group`'s parts from `group.map` (docs/spec/map-element.md, 3, Rebuild): a part
 * still named keeps its id, animations and time; new parts get the default steps after the
 * map's last step; parts of other names stay on top.
 */
export function rebuildMap(
  doc: Pick<ArtboardDocument, 'theme'>,
  group: GroupElement,
  geo: GeoData,
) {
  const spec = group.map!
  const aspect = aspectOf(viewOf(spec, geo.countries))
  const height = Math.round(group.width / aspect)
  if (Math.abs(height - group.height) > 1) {
    group.y = Math.round(group.y + (group.height - height) / 2)
    group.height = height
  }
  const w = group.width
  const h = group.height
  const f = frameOf(spec, geo.countries, w, h)
  const colors = mapColors(doc, spec)
  const whole: Box = { x: 0, y: 0, width: w, height: h }
  const parts: CanvasElement[] = []
  const shape = (name: string, box: Box, path: string, look: Partial<ShapeElement>) =>
    parts.push(createShape({ name, ...round(box), shapeId: 'rect', path, strokeWidth: 0, ...look }))

  const edge =
    spec.region === 'world' && f.view.projection === 'equal-earth'
      ? [worldEdge(0).map(f.px)]
      : [
          [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
          ] as Pt[],
        ]
  shape('Water', whole, pathIn(edge, whole, true), { fill: colors.water })
  const hair = Math.max(0.5, Math.round((w / 1200) * 10) / 10)
  shape(
    'Land',
    whole,
    pathIn(
      polygons(
        f,
        geo.countries.flatMap((c) => c.rings),
      ),
      whole,
      true,
    ),
    { fill: colors.land, stroke: colors.border, strokeWidth: hair, fillRule: 'evenodd' },
  )
  if (spec.states && geo.regions) {
    const region = spec.region
    const shown = (c: string) =>
      typeof region === 'object' && 'country' in region
        ? c === region.country
        : region === 'world'
          ? !!spec.highlights?.includes(c)
          : true
    const lines = polygons(
      f,
      geo.regions.filter((r) => shown(r.country)).flatMap((r) => r.rings),
    )
    if (lines.length)
      shape('States', whole, pathIn(lines, whole, true), {
        fill: 'transparent',
        stroke: colors.border,
        strokeWidth: hair / 2,
      })
  }
  for (const id of spec.highlights ?? []) {
    const country = geo.countries.find((c) => c.id === id)
    const lines = country ? polygons(f, country.rings) : []
    if (!lines.length) continue
    const box = boxOf(lines)
    shape(`Highlight: ${country!.name}`, box, pathIn(lines, box, true), {
      fill: colors.highlight,
      stroke: colors.border,
      strokeWidth: hair,
      fillRule: 'evenodd',
    })
  }
  const routeWidth = Math.max(2, Math.round(w / 260))
  for (const r of spec.routes ?? []) {
    const lines = routeLines(f, spec, r)
    if (!lines.length) continue
    const box = boxOf(lines)
    shape(routeName(r), box, pathIn(lines, box, false), {
      fill: 'transparent',
      stroke: colors.route,
      strokeWidth: routeWidth,
      strokeCap: 'round',
      strokeJoin: 'round',
    })
  }
  const radius = Math.max(5, Math.round(w / 130))
  const fontSize = Math.max(12, Math.round(w / 48))
  const font = themeOf(doc).fonts.minor
  for (const p of spec.places ?? []) {
    const [cx, cy] = f.px([p.lon, p.lat])
    parts.push(
      createShape({
        name: `Marker: ${p.name}`,
        ...round({ x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2 }),
        shapeId: 'circle',
        fill: colors.marker,
        stroke: colors.land,
        strokeWidth: Math.max(1, radius / 4),
      }),
    )
  }
  for (const p of spec.places ?? []) {
    const [cx, cy] = f.px([p.lon, p.lat])
    parts.push(
      createText({
        name: `Label: ${p.name}`,
        ...round({
          x: cx + radius * 1.6,
          y: cy - fontSize * 0.65,
          width: Math.ceil(p.name.length * fontSize * 0.62) + fontSize,
          height: Math.round(fontSize * 1.3),
        }),
        text: p.name,
        fontFamily: font,
        fontSize,
        fontWeight: 600,
        color: colors.label,
      }),
    )
  }
  keepAndAnimate(group, parts, spec)
}

const NAMED = /^(Water|Land|States|Highlight: |Route: |Marker: |Label: )/

/** the old parts' ids, animations and times kept; new parts' default steps appended */
function keepAndAnimate(group: GroupElement, parts: CanvasElement[], spec: MapSpec) {
  const old = new Map(group.children.filter((c) => c.name).map((c) => [c.name!, c]))
  const fresh = new Set<CanvasElement>()
  for (const part of parts) {
    const before = old.get(part.name!)
    if (!before) {
      fresh.add(part)
      continue
    }
    part.id = before.id
    for (const key of ['animation', 'animations', 'time'] as const)
      if (before[key]) Object.assign(part, { [key]: before[key] })
  }
  const byName = new Map(parts.map((p) => [p.name!, p]))
  let order = Math.max(
    0,
    ...group.children.flatMap((c) =>
      [c.animation, ...(c.animations ?? [])].map((a) => a?.order ?? 0),
    ),
  )
  let first = !group.children.some((c) => c.animation)
  // ms the route drawn last still runs: the next step of its own waits for it
  let drawing = 0
  const animate = (name: string, a: ElementAnimation, gap: number) => {
    const part = byName.get(name)
    if (!part || !fresh.has(part)) return
    const delay = a.sync ? a.delay : first ? 0 : drawing ? drawing + 300 : gap
    if (!a.sync) drawing = 0
    part.animation = { ...a, order: ++order, delay }
    first = false
  }
  const shown = new Set<string>()
  const place = (name: string, sync?: string) => {
    if (shown.has(name)) return
    shown.add(name)
    const marker = byName.get(`Marker: ${name}`)
    animate(`Marker: ${name}`, step('scale-in', 400, sync ? { sync } : {}), 300)
    animate(`Label: ${name}`, step('fade', 300, { sync: marker?.id, delay: 150 }), 150)
  }
  for (const part of parts)
    if (part.name!.startsWith('Highlight: ')) animate(part.name!, step('fade', 600), 150)
  const onRoute = new Set((spec.routes ?? []).flatMap((r) => [r.from, r.to]))
  for (const p of spec.places ?? []) if (!onRoute.has(p.name)) place(p.name)
  for (const r of spec.routes ?? []) {
    place(r.from)
    const route = byName.get(routeName(r))
    if (!route) continue
    const length = route.type === 'shape' ? Math.hypot(route.width, route.height) : 0
    const duration = Math.round(Math.min(2600, Math.max(1200, length / 0.6)))
    animate(routeName(r), step('route-draw', duration), 300)
    if (fresh.has(route)) drawing = duration
    place(r.to, route.id)
  }
  const extra = group.children.filter((c) => !c.name || !NAMED.test(c.name))
  group.children = [...parts, ...extra]
}

/** a new map group, its parts built (Insert › Map, addMap) */
export function createMap(
  doc: Pick<ArtboardDocument, 'theme'>,
  geo: GeoData,
  spec: MapSpec,
  box: Box,
): GroupElement {
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    ...box,
    rotation: 0,
    opacity: 1,
    name: 'Map',
    children: [],
    map: spec,
  }
  rebuildMap(doc, group, geo)
  return group
}

/**
 * a new map on a page of `page`'s size: 80 % of its width or height at the region's aspect,
 * centred, unless the box says otherwise (Insert › Map, addMap)
 */
export function newMap(
  doc: Pick<ArtboardDocument, 'theme'>,
  geo: GeoData,
  spec: MapSpec,
  page: { width: number; height: number },
  box: Partial<Box> = {},
): GroupElement {
  const aspect = aspectOf(viewOf(spec, geo.countries))
  const width = Math.round(box.width ?? Math.min(page.width * 0.8, page.height * 0.8 * aspect))
  const height = Math.round(width / aspect)
  return createMap(doc, geo, spec, {
    x: box.x ?? Math.round((page.width - width) / 2),
    y: box.y ?? Math.round((page.height - height) / 2),
    width,
    height,
  })
}
