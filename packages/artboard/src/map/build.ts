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
import type { MapCameraStop, MapVehicle } from '../types-map'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import { buildTimeline } from '../animation/timeline-build'
import { themeOf } from '../utils/theme'
import { mixColors } from '../utils/color'
import { uid } from '../utils/id'
import { iconSrc } from '../utils/generated-icon'
import { lucideMarkup } from '../icons/lucide-markup'
import {
  cameraMostBetween,
  cameraScales,
  cameraShots,
  cameraStep,
  counterStep,
  type Rect,
} from './camera'
import { fitBounds, mapFont, placeLabels, stepColors, videoTextFloor } from './layout'
import { Car, Plane, Rocket, Ship, type IconNode } from 'lucide'

const VEHICLE_ICONS: Record<MapVehicle, IconNode> = {
  plane: Plane,
  rocket: Rocket,
  car: Car,
  ship: Ship,
}

/** what a map reads of its document: the theme, embedded fonts, the kind and frame */
type MapDoc = Pick<ArtboardDocument, 'theme'> &
  Partial<Pick<ArtboardDocument, 'fonts' | 'kind' | 'width' | 'height'>>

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

function viewOf(spec: MapSpec, countries: GeoCountry[]): View {
  const projection = projectionOf(spec)
  const { points, lon0, pad } = regionPoints(spec.region, projection, countries)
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

/** the points a region's frame holds, the middle meridian and the margin round them */
function regionPoints(
  region: MapSpec['region'],
  projection: MapProjection,
  countries: GeoCountry[],
): { points: LonLat[]; lon0: number; pad: number } {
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
  return { points, lon0, pad }
}

const aspectOf = (v: View) => (v.x1 - v.x0) / (v.y1 - v.y0)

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
  const view = fitBounds(viewOf(spec, countries), w / h)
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

const routeName = (r: { from: string; to: string }) => `Route: ${r.from} → ${r.to}`

/** a route's own draw time at 600 px/s, and the wait before it (map-element.md, 3) */
const drawTime = (route: CanvasElement) =>
  Math.round(Math.min(2600, Math.max(1200, Math.hypot(route.width, route.height) / 0.6)))
const ROUTE_GAP = 300

/**
 * A route's `duration` or `delay` cleared (setMapRoute null): its kept step goes back to the
 * map's own, as a route added on its own gets it; a rebuild leaves a field the route lacks
 * as the step has it, the Animate panel's to change.
 */
export function clearRouteTiming(
  group: GroupElement,
  r: { from: string; to: string },
  keys: ('duration' | 'delay')[],
) {
  const part = [...group.children, ...group.children.flatMap(viewChildren)].find(
    (c) => c.name === routeName(r),
  )
  if (part?.animation?.effect !== 'route-draw') return false
  const { duration, delay } = part.animation
  if (keys.includes('duration')) part.animation.duration = drawTime(part)
  if (keys.includes('delay')) part.animation.delay = ROUTE_GAP
  return duration !== part.animation.duration || delay !== part.animation.delay
}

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
export function rebuildMap(doc: MapDoc, group: GroupElement, geo: GeoData) {
  const spec = group.map!
  const w = group.width
  const h = group.height
  const f = frameOf(spec, geo.countries, w, h)
  const colors = mapColors(doc, spec)
  const whole: Box = { x: 0, y: 0, width: w, height: h }
  const shots = cameraShots(spec.camera ?? [], (v) => cameraFrame(f, v, geo.countries), w, h)
  const camera = shots.length ? cameraStep(spec.camera!, shots, w, h) : undefined
  // strokes scale with the camera: thinned by the square root of the largest scale its eased
  // keyframes reach, which an overshoot puts past the stops' (map-element.md, 7)
  const thin = Math.sqrt(Math.max(1, ...(camera ? cameraScales(camera) : []).map((k) => k.scale)))
  /** a part's point that stays put while the camera's scale is undone round it */
  const anchors = new Map<CanvasElement, Pt>()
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
  const hair = Math.round(Math.max(0.5, Math.round((w / 1200) * 10) / 10 / thin) * 100) / 100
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
  const scale = valueScale(spec, geo.countries, colors)
  scale.forEach((bin, i) => {
    const lines = polygons(
      f,
      bin.countries.flatMap((c) => c.rings),
    )
    if (!lines.length) return
    const box = boxOf(lines)
    shape(`Values ${i + 1}`, box, pathIn(lines, box, true), {
      fill: bin.color,
      stroke: colors.border,
      strokeWidth: hair,
      fillRule: 'evenodd',
    })
  })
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
        strokeWidth: Math.max(0.5, Math.round(hair * 50) / 100),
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
  const radius = Math.max(5, Math.round(w / 130))
  /** a vehicle's least size on screen: 24 px, never smaller than a marker */
  const least = Math.max(24, radius * 2)
  const vehicles = new Map<CanvasElement, number>()
  for (const r of spec.routes ?? []) {
    const lines = routeLines(f, spec, r)
    if (!lines.length) continue
    const box = boxOf(lines)
    const color = r.color ?? colors.route
    const width = r.width ?? Math.max(2, Math.round(w / 260))
    shape(routeName(r), box, pathIn(lines, box, false), {
      fill: 'transparent',
      stroke: color,
      strokeWidth: Math.round((width / thin) * 100) / 100,
      strokeCap: 'round',
      strokeJoin: 'round',
      ...(r.dash ? { strokeStyle: r.dash } : {}),
    })
    const last = lines.at(-1)!
    const [ax, ay] = last.at(-1)!
    const [bx, by] = last.at(-2) ?? last[0]!
    const len = Math.hypot(ax - bx, ay - by) || 1
    const [ux, uy] = [(ax - bx) / len, (ay - by) / len]
    if (r.arrow) {
      const s = width * 3 + 4
      const tri: Pt[] = [
        [ax + ux * s * 0.4, ay + uy * s * 0.4],
        [ax - ux * s * 0.6 - uy * s * 0.55, ay - uy * s * 0.6 + ux * s * 0.55],
        [ax - ux * s * 0.6 + uy * s * 0.55, ay - uy * s * 0.6 - ux * s * 0.55],
      ]
      const at = boxOf([tri])
      shape(`Arrow: ${r.from} → ${r.to}`, at, pathIn([tri], at, true), { fill: color })
      anchors.set(parts.at(-1)!, tri[0]!)
    }
    if (r.vehicle) {
      // its size without a camera; under one, sizeVehicles sets it once the steps are known
      const size = Math.max(least, width * 5)
      const [sx, sy] = lines[0]![0]!
      const d = lines
        .map((line) =>
          line.map(([x, y], i) => `${i ? 'L' : 'M'}${n2(x - sx)} ${n2(y - sy)}`).join(''),
        )
        .join('')
      const icon = {
        kind: 'icon' as const,
        name: r.vehicle,
        markup: lucideMarkup(VEHICLE_ICONS[r.vehicle]),
        color,
        strokeWidth: 2,
      }
      const vehicle = createImage({
        name: vehicleName(r),
        ...round({ x: sx - size / 2, y: sy - size / 2, width: size, height: size }),
        naturalAspect: 1,
        src: iconSrc(icon),
        generated: icon,
      })
      vehicle.animation = step('path', 0, { path: d })
      vehicles.set(vehicle, width)
      anchors.set(vehicle, [sx, sy])
    }
  }
  const fontSize = Math.max(12, Math.round(w / 48))
  const label = [...group.children, ...group.children.flatMap(viewChildren)].find(
    (c) => c.type === 'text' && c.name?.startsWith('Label: '),
  )
  const font = mapFont(doc, label?.type === 'text' ? label.fontFamily : undefined)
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
    anchors.set(parts.at(-1)!, [cx, cy])
  }
  const labels = (spec.places ?? []).map((p) => {
    const at = f.px([p.lon, p.lat])
    const [x, y] = at
    // a stop shows the window round its centre that its scale fits to the map, beyond its frame
    const views = shots
      .filter(({ frame: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
      .map(({ s, cx, cy }) => ({
        s,
        rect: [cx - w / 2 / s, cy - h / 2 / s, cx + w / 2 / s, cy + h / 2 / s] as Rect,
      }))
    return {
      ...p,
      at,
      w: Math.ceil(p.name.length * fontSize * 0.62) + fontSize,
      h: Math.round(fontSize * 1.3),
      views,
    }
  })
  const spots = placeLabels(labels, radius, f, geo.places)
  labels.forEach((p, i) => {
    const spot = spots[i]
    if (!spot) return
    parts.push(
      createText({
        name: `Label: ${p.name}`,
        ...round({ ...spot, width: p.w, height: p.h }),
        text: p.name,
        fontFamily: font,
        fontSize,
        fontWeight: 600,
        color: colors.label,
      }),
    )
    anchors.set(parts.at(-1)!, p.at)
  })
  parts.push(...vehicles.keys())
  if (scale.length) parts.push(legendOf(scale, fontSize, font, colors, h, videoTextFloor(doc)))
  const old = [...group.children, ...group.children.flatMap(viewChildren)]
  keepAndAnimate(old, parts, spec)
  const own = (c: CanvasElement) => !c.name || !NAMED.test(c.name)
  const extra = group.children.filter(own)
  // the user's own layers inside the View zoom with the camera, and stay when it goes
  const viewExtra = group.children.flatMap(viewChildren).filter(own)
  const viewId = old.find((c) => c.name === 'View')?.id ?? uid()
  // the camera's inverse steps are made again (or dropped) on every rebuild
  for (const p of parts) {
    const kept = (p.animations ?? []).filter(
      (a) => !(a.effect === 'keyframes' && a.sync === viewId),
    )
    if (kept.length) p.animations = kept
    else delete p.animations
  }
  if (!camera) {
    delete group.clipShape
    group.children = [...parts, ...viewExtra, ...extra]
    return
  }
  const orders = parts.flatMap((p) =>
    [p.animation, ...(p.animations ?? [])].map((a) => a?.order ?? 1),
  )
  const cam = { ...camera, order: Math.max(0, Math.min(...orders) - 1) }
  // last in order, so a step synced to the part finds its own steps first; the sync starts
  // it with the camera all the same
  const last = Math.max(...orders) + 1
  const view: GroupElement = {
    id: viewId,
    type: 'group',
    ...whole,
    rotation: 0,
    opacity: 1,
    name: 'View',
    children: [...parts.filter((p) => p.name !== 'Legend'), ...viewExtra],
    animation: cam,
  }
  sizeVehicles({ ...view, children: parts }, vehicles, anchors, thin, least)
  for (const [p, [ax, ay]] of anchors) {
    const origin: [number, number] = [((ax - p.x) / p.width) * 100, ((ay - p.y) / p.height) * 100]
    p.animations = [...(p.animations ?? []), { ...counterStep(cam, viewId, origin), order: last }]
  }
  group.clipShape = { inset: [0, 0, 0, 0] }
  group.children = [view, ...parts.filter((p) => p.name === 'Legend'), ...extra]
}

/**
 * Under a camera a vehicle keeps its size on screen, so it is 5 route widths of the route as
 * drawn at the closest the camera comes while the route plays (map-element.md, 7, Vehicles).
 * The camera's and the route's starts are the playback's, on a page of the map alone: steps
 * of other elements between the map's are not counted.
 */
function sizeVehicles(
  map: GroupElement,
  vehicles: Map<CanvasElement, number>,
  anchors: Map<CanvasElement, Pt>,
  thin: number,
  least: number,
) {
  const starts = new Map<string, number>()
  let t = 0
  for (const s of buildTimeline({ ...createPage(), elements: [map] }).auto) {
    t += s.delay
    if (s.index === undefined && !starts.has(s.id)) starts.set(s.id, t)
  }
  const camera = map.animation!
  const zero = starts.get(map.id) ?? 0
  const byId = new Map(map.children.map((p) => [p.id, p]))
  for (const [vehicle, width] of vehicles) {
    const route = byId.get(vehicle.animation?.sync ?? '')
    const from = (starts.get(route?.id ?? '') ?? zero) - zero
    const s = cameraMostBetween(camera, from, from + (route?.animation?.duration ?? 0))
    const size = Math.max(least, (width * 5 * s) / thin)
    const [x, y] = anchors.get(vehicle)!
    Object.assign(vehicle, round({ x: x - size / 2, y: y - size / 2, width: size, height: size }))
  }
}

const viewChildren = (c: CanvasElement) =>
  c.type === 'group' && c.name === 'View' ? c.children : []

/** a camera stop's frame in the map's px (docs/spec/map-element.md, 7) */
function cameraFrame(f: Frame, v: MapCameraStop['view'], countries: GeoCountry[]): Rect {
  if (v === 'world') return [0, 0, f.w, f.h]
  if ('zoom' in v) {
    const [cx, cy] = f.px([v.lon, v.lat])
    const [dx, dy] = [f.w / v.zoom / 2, f.h / v.zoom / 2]
    return [cx - dx, cy - dy, cx + dx, cy + dy]
  }
  const { points, pad } = regionPoints(v, f.view.projection, countries)
  const b = boxOf([points.map(f.px)])
  const [dx, dy] = [b.width * pad, b.height * pad]
  return [b.x - dx, b.y - dy, b.x + b.width + dx, b.y + b.height + dy]
}

/** the value scale's steps: equal intervals, from light to the highlight colour */
function valueScale(
  spec: MapSpec,
  countries: GeoCountry[],
  colors: Record<MapColorKey, string>,
): { lo: number; hi: number; color: string; countries: GeoCountry[] }[] {
  // ids the data has no country for set no part of the scale
  const entries = Object.entries(spec.values ?? {}).filter(([id]) =>
    countries.some((c) => c.id === id),
  )
  if (!entries.length) return []
  const nums = entries.map((e) => e[1])
  const [lo, hi] = [Math.min(...nums), Math.max(...nums)]
  const k = Math.min(5, new Set(nums).size)
  const span = (hi - lo) / k
  const steps = stepColors(colors, k)
  const bins = Array.from({ length: k }, (_, i) => ({
    lo: lo + span * i,
    hi: i === k - 1 ? hi : lo + span * (i + 1),
    color: steps[i]!,
    countries: [] as GeoCountry[],
  }))
  for (const [id, v] of entries) {
    const country = countries.find((c) => c.id === id)
    if (country)
      bins[k === 1 ? 0 : Math.min(k - 1, Math.floor((v - lo) / span))]!.countries.push(country)
  }
  return bins
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })

/** the scale's legend at the map's bottom left: a swatch and a range per step */
function legendOf(
  scale: ReturnType<typeof valueScale>,
  fontSize: number,
  font: string,
  colors: Record<MapColorKey, string>,
  h: number,
  floor: number,
): GroupElement {
  const size = Math.max(floor, Math.round(fontSize * 0.8))
  const row = Math.round(size * 1.5)
  const pad = Math.round(size * 0.6)
  // room for "66.4 – 77.9" on one line: the check measures it wider than it draws
  const width = Math.round(size * 10.5)
  const height = row * scale.length + pad * 2 - (row - size)
  const children: CanvasElement[] = [
    createShape({
      x: 0,
      y: 0,
      width,
      height,
      shapeId: 'rect',
      fill: colors.land,
      opacity: 0.85,
      strokeWidth: 0,
    }),
  ]
  scale.forEach((bin, i) => {
    const y = pad + row * (scale.length - 1 - i)
    children.push(
      createShape({
        x: pad,
        y,
        width: size,
        height: size,
        shapeId: 'rect',
        fill: bin.color,
        strokeWidth: 0,
      }),
      createText({
        x: pad + size * 1.5,
        y: y - size * 0.15,
        width: width - pad * 2 - size * 1.5,
        height: Math.round(size * 1.3),
        text:
          bin.lo === bin.hi
            ? compact.format(bin.lo)
            : `${compact.format(bin.lo)} – ${compact.format(bin.hi)}`,
        fontFamily: font,
        fontSize: size,
        color: colors.label,
      }),
    )
  })
  return {
    id: uid(),
    type: 'group',
    x: pad,
    y: h - height - pad,
    width,
    height,
    rotation: 0,
    opacity: 1,
    name: 'Legend',
    children,
  }
}

const vehicleName = (r: { from: string; to: string }) => `Vehicle: ${r.from} → ${r.to}`

// whole names, so a layer of the user's own called "Watermark" or "Viewpoint" is theirs
const NAMED =
  /^((Water|Land|States|View|Legend|Values \d+)$|(Highlight|Route|Arrow|Vehicle|Marker|Label): )/

/** the old parts' ids, animations and times kept; new parts' default steps appended */
function keepAndAnimate(children: CanvasElement[], parts: CanvasElement[], spec: MapSpec) {
  const old = new Map(children.filter((c) => c.name).map((c) => [c.name!, c]))
  const fresh = new Set<CanvasElement>()
  // a vehicle's path follows its route: it is built again, only its order kept
  const built = new Map(parts.map((p) => [p, p.animation]))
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
    ...children.flatMap((c) => [c.animation, ...(c.animations ?? [])].map((a) => a?.order ?? 0)),
  )
  let first = !children.some((c) => c.animation && c.name !== 'View')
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
    if (/^Values \d/.test(part.name!)) animate(part.name!, step('fade', 600), 150)
  animate('Legend', step('fade', 400), 150)
  for (const part of parts)
    if (part.name!.startsWith('Highlight: ')) animate(part.name!, step('fade', 600), 150)
  const onRoute = new Set((spec.routes ?? []).flatMap((r) => [r.from, r.to]))
  for (const p of spec.places ?? []) if (!onRoute.has(p.name)) place(p.name)
  for (const r of spec.routes ?? []) {
    place(r.from)
    const route = byName.get(routeName(r))
    if (!route) continue
    const duration = r.duration ?? drawTime(route)
    animate(routeName(r), step('route-draw', duration), ROUTE_GAP)
    if (route.animation?.effect === 'route-draw') {
      const a = {
        ...route.animation,
        ...(r.duration !== undefined ? { duration: r.duration } : {}),
        ...(r.delay !== undefined ? { delay: r.delay } : {}),
      }
      // the rider is the Animate panel's to choose, unless a vehicle comes or goes
      const params = { ...a.params }
      if (r.vehicle) params.follower = 'none'
      else if (old.has(vehicleName(r))) delete params.follower
      if (Object.keys(params).length) a.params = params
      else delete a.params
      route.animation = a
    }
    if (fresh.has(route)) drawing = route.animation?.duration ?? duration
    place(r.to, route.id)
    animate(`Arrow: ${r.from} → ${r.to}`, step('scale-in', 300, { sync: route.id }), 0)
    const vehicle = byName.get(vehicleName(r))
    const path = vehicle && built.get(vehicle)?.path
    if (vehicle && path) {
      const turns = r.vehicle === 'plane' || r.vehicle === 'rocket'
      vehicle.animation = step('path', route.animation?.duration ?? duration, {
        path,
        sync: route.id,
        easing: route.animation?.easing ?? 'glide',
        order: vehicle.animation?.order ?? ++order,
        ...(turns ? { params: { orient: true, facing: -45 } } : {}),
      })
      // hidden until its route starts, not parked on the start before
      const others = (vehicle.animations ?? []).filter((a) => a.sync !== route.id)
      vehicle.animations = [
        ...others,
        step('fade', 250, { sync: route.id, order: vehicle.animation.order }),
      ]
    }
  }
}

/** a new map group, its parts built (Insert › Map, addMap) */
export function createMap(doc: MapDoc, geo: GeoData, spec: MapSpec, box: Box): GroupElement {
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
  doc: MapDoc,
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
