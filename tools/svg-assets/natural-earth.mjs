#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Continent, region and world outline maps for the SVG asset library, built from Natural Earth
// (public domain; docs/spec/assets-sources.md, docs/spec/svg-asset-library.md, 14, Map outlines).
//
//   node tools/svg-assets/natural-earth.mjs --data <folder> --out <folder>
//
// <folder> holds the unzipped downloads ne_50m_land/ and ne_110m_geography_regions_polys/. The
// script reads them with its own shapefile reader (lib/shapefile.mjs); nothing in the download runs.
// Land is drawn as one filled shape per map, traced from a raster of the land polygons, so no
// country border, label, flag or claim appears. Continents take the land nearest to Natural
// Earth's continent and island-group areas; regions are the land inside a frame.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDbf, readShp } from './lib/shapefile.mjs'
import {
  fillRings,
  makeGrid,
  ringArea,
  ringsPath,
  simplifyRing,
  spreadLabels,
  traceCells,
} from './lib/outline.mjs'
import { checkAsset } from './lib/rules.mjs'

const RAD = Math.PI / 180
/** The ink of every map's land fill (`ground`). */
const INK = '#2F4858'
/**
 * The coastline (`outline`) looks the same, one step off: the editor resolves the group's
 * stroke onto the land path and matches a stroke to the path's own swatch first, so with one
 * colour a recolour of the land would take the coastline with it.
 */
const COAST_INK = '#2F4857'
/** Coastline width on the 1000-unit side: thin enough to keep bays, thick enough for islets. */
const COAST = 3
/** Raster cells per output unit. */
const CELLS = 4
/** The empty border round a continent or the world, and round a framed region, in units. */
const MARGIN = { shape: 12, frame: 4 }
/** Islands smaller than this many square units are left out. */
const MIN_AREA = 4
/** Simplification tolerances tried in turn until the file is under the size it aims for. */
const TOLERANCES = [0.45, 0.6, 0.75, 0.9, 1.1, 1.3, 1.6]
/** Half the 40 KB limit: the checker warns above it (section 1, Size). */
const AIM_BYTES = 20480
export const AUTHOR = 'GladOffice (Natural Earth data)'

/** Equal Earth (Šavrič, Patterson and Jenny, 2018), y up. */
export function equalEarth([lon, lat]) {
  const [A1, A2, A3, A4, M] = [1.340264, -0.081106, 0.000893, 0.003796, Math.sqrt(3) / 2]
  const theta = Math.asin(M * Math.sin(lat * RAD))
  const t2 = theta * theta
  const t6 = t2 * t2 * t2
  return [
    (lon * RAD * Math.cos(theta)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))),
    theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)),
  ]
}

/** Lambert azimuthal equal-area about [lon0, lat0], y up. */
export function azimuthal([lon0, lat0]) {
  const [s0, c0] = [Math.sin(lat0 * RAD), Math.cos(lat0 * RAD)]
  return ([lon, lat]) => {
    const [s, c] = [Math.sin(lat * RAD), Math.cos(lat * RAD)]
    const dl = (lon - lon0) * RAD
    const k = Math.sqrt(2 / Math.max(1e-9, 1 + s0 * s + c0 * c * Math.cos(dl)))
    return [k * c * Math.sin(dl), k * (c0 * s - s0 * c * Math.cos(dl))]
  }
}

const tagged = (...tags) => ['map', ...tags, 'geography']
/**
 * The maps. `continent`: the land Natural Earth's areas of that REGION are nearest to (`within`
 * keeps only land whose centre is in a lon/lat box); `box`: the land inside a lon/lat frame.
 */
export const MAPS = [
  {
    slug: 'world',
    name: 'World map',
    tags: ['map', 'world', 'earth', 'continents', 'globe', 'geography'],
    world: true,
  },
  {
    slug: 'africa',
    name: 'Map of Africa',
    tags: tagged('africa', 'continent'),
    continent: 'Africa',
    centre: [18, 2],
  },
  {
    slug: 'antarctica',
    name: 'Map of Antarctica',
    tags: tagged('antarctica', 'continent', 'south-pole'),
    continent: 'Antarctica',
    centre: [0, -90],
  },
  {
    slug: 'asia',
    name: 'Map of Asia',
    tags: tagged('asia', 'continent'),
    continent: 'Asia',
    centre: [100, 40],
  },
  {
    slug: 'europe',
    name: 'Map of Europe',
    tags: tagged('europe', 'continent'),
    continent: 'Europe',
    centre: [18, 54],
  },
  {
    slug: 'north-america',
    name: 'Map of North America',
    tags: tagged('north-america', 'america', 'continent'),
    continent: 'North America',
    centre: [-98, 48],
  },
  {
    slug: 'south-america',
    name: 'Map of South America',
    tags: tagged('south-america', 'america', 'continent'),
    continent: 'South America',
    centre: [-60, -22],
  },
  {
    slug: 'oceania',
    name: 'Map of Oceania',
    tags: tagged('oceania', 'australia', 'continent', 'pacific'),
    continent: 'Oceania',
    centre: [152, -24],
    within: [110, -50, 180, 0],
  },
  {
    slug: 'southeast-asia',
    name: 'Map of Southeast Asia',
    tags: tagged('southeast-asia', 'asia', 'region'),
    box: [92, -12, 142, 24],
  },
  {
    slug: 'east-asia',
    name: 'Map of East Asia',
    tags: tagged('east-asia', 'asia', 'region'),
    box: [73, 18, 146, 54],
  },
  {
    slug: 'south-asia',
    name: 'Map of South Asia',
    tags: tagged('south-asia', 'asia', 'region'),
    box: [60, 5, 98, 38],
  },
  {
    slug: 'middle-east',
    name: 'Map of the Middle East',
    tags: tagged('middle-east', 'region'),
    box: [24, 12, 63, 42],
  },
  {
    slug: 'central-america',
    name: 'Map of Central America',
    tags: tagged('central-america', 'america', 'region'),
    box: [-94, 6, -76, 19],
  },
  {
    slug: 'caribbean',
    name: 'Map of the Caribbean',
    tags: tagged('caribbean', 'islands', 'region'),
    box: [-86, 9, -59, 27],
  },
  {
    slug: 'mediterranean',
    name: 'Map of the Mediterranean',
    tags: tagged('mediterranean', 'sea', 'region'),
    box: [-10, 29, 37, 47],
  },
  {
    slug: 'scandinavia',
    name: 'Map of Scandinavia',
    tags: tagged('scandinavia', 'nordic', 'region'),
    box: [3, 54, 33, 71.5],
  },
]

/** The land rings and the continent areas of a Natural Earth download folder. */
export function readNaturalEarth(dir) {
  const read = (name, ext) => readFileSync(join(dir, name, `${name}.${ext}`))
  const land = readShp(read('ne_50m_land', 'shp')).flatMap((r) => r?.rings ?? [])
  const shapes = readShp(read('ne_110m_geography_regions_polys', 'shp'))
  const rows = readDbf(read('ne_110m_geography_regions_polys', 'dbf'))
  if (shapes.length !== rows.length) throw new Error('the regions .shp and .dbf disagree')
  // Continent areas last, so they win where an island group's area overlaps them.
  const areas = rows
    .map((row, i) => ({
      region: row.REGION,
      continent: row.FEATURECLA === 'Continent',
      rings: shapes[i]?.rings ?? [],
    }))
    .filter((a) => a.region && a.rings.length)
    .sort((a, b) => Number(a.continent) - Number(b.continent))
  return { land, areas }
}

const boxOf = (points) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
  }
  return box
}

/** The boundary of a lon/lat box, sampled so a projection bends it. */
function boxRing([west, south, east, north], n = 48) {
  const ring = []
  for (let i = 0; i < n; i++) ring.push([west + ((east - west) * i) / n, south])
  for (let i = 0; i < n; i++) ring.push([east, south + ((north - south) * i) / n])
  for (let i = 0; i < n; i++) ring.push([east - ((east - west) * i) / n, north])
  for (let i = 0; i < n; i++) ring.push([west, north - ((north - south) * i) / n])
  return ring
}

const centreOf = (ring) => {
  const [w, s, e, n] = boxOf(ring)
  return [(w + e) / 2, (s + n) / 2]
}
const inBox = ([lon, lat], [w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n
/** The centre of a map's azimuthal projection. */
const centreOfMap = (spec) => spec.centre ?? centreOf(boxRing(spec.box))

/**
 * Whether a ring stays clear of the far side of an azimuthal map: a ring that comes within 30° of
 * the centre's antipode wraps round the projection's rim and would fill the map inside out.
 */
function nearSide(spec) {
  if (spec.world) return () => true
  const [lon0, lat0] = centreOfMap(spec)
  const [s0, c0] = [Math.sin(lat0 * RAD), Math.cos(lat0 * RAD)]
  const limit = Math.cos(150 * RAD)
  return (ring) =>
    ring.every(
      ([lon, lat]) =>
        s0 * Math.sin(lat * RAD) + c0 * Math.cos(lat * RAD) * Math.cos((lon - lon0) * RAD) > limit,
    )
}

/**
 * The kept land of one map on a grid over `window` ([minX, minY, maxX, maxY] in the map's
 * units, y down) with `step` units per cell: its traced rings, in map units.
 */
function landRings(spec, data, place, window, step) {
  const [x0, y0, x1, y1] = window
  const grid = makeGrid(x0, y0, Math.ceil((x1 - x0) / step), Math.ceil((y1 - y0) / step), step)
  const near = nearSide(spec)
  let land = data.land.filter(near)
  if (spec.world) land = land.filter((ring) => boxOf(ring)[3] > -60) // no Antarctica
  if (spec.within) land = land.filter((ring) => inBox(centreOf(ring), spec.within))
  fillRings(
    grid,
    land.map((ring) => ring.map(place)),
  )
  if (spec.continent) {
    const names = [...new Set(data.areas.map((a) => a.region))]
    const labels = makeGrid(x0, y0, grid.width, grid.height, step)
    for (const area of data.areas)
      fillRings(
        labels,
        area.rings.filter(near).map((ring) => ring.map(place)),
        names.indexOf(area.region) + 1,
      )
    const seeds = labels.cells.map((label, c) => (grid.cells[c] ? label : 0))
    const nearest = spreadLabels(grid, seeds)
    const target = names.indexOf(spec.continent) + 1
    for (let c = 0; c < grid.cells.length; c++) if (nearest[c] !== target) grid.cells[c] = 0
  }
  return traceCells(grid).map((ring) => ring.map(([x, y]) => [x0 + x * step, y0 + y * step]))
}

/** The asset file of one map, at the first tolerance that keeps it under the aimed size. */
export function mapSvg(spec, data, { cells = CELLS } = {}) {
  const project = spec.world ? equalEarth : azimuthal(centreOfMap(spec))
  const flip = ([x, y]) => [x, -y]
  const unit = (point) => flip(project(point))
  // First pass, coarse: where the kept land lies (a framed region: the frame itself).
  let content
  if (spec.box) content = boxOf(boxRing(spec.box).map(unit))
  else {
    const extent = boxOf(
      (spec.world
        ? data.land.flat()
        : data.areas.filter((a) => a.region === spec.continent).flatMap((a) => a.rings.flat())
      ).map(unit),
    )
    const pad = Math.max(extent[2] - extent[0], extent[3] - extent[1]) * 0.15
    const window = [extent[0] - pad, extent[1] - pad, extent[2] + pad, extent[3] + pad]
    const step = Math.max(window[2] - window[0], window[3] - window[1]) / 1000
    const rings = landRings(spec, data, unit, window, step).filter(
      (ring) => Math.abs(ringArea(ring)) >= MIN_AREA * step * step,
    )
    content = boxOf(rings.flat())
  }
  // Second pass, fine: the content scaled so its longer side and the margins make 1000.
  const margin = spec.box ? MARGIN.frame : MARGIN.shape
  const [w, h] = [content[2] - content[0], content[3] - content[1]]
  const k = (1000 - 2 * margin) / Math.max(w, h)
  const W = Math.max(250, Math.round(w * k + 2 * margin))
  const H = Math.max(250, Math.round(h * k + 2 * margin))
  const dx = (W - w * k) / 2
  const dy = (H - h * k) / 2
  const place = (point) => {
    const [x, y] = unit(point)
    return [(x - content[0]) * k + dx, (y - content[1]) * k + dy]
  }
  // A shape may reach a little past the coarse pass's box: trace with room, then fit the margins.
  const window = spec.box ? [dx, dy, W - dx, H - dy] : [-margin, -margin, W + margin, H + margin]
  let rings = landRings(spec, data, place, window, 1 / cells).filter(
    (ring) => Math.abs(ringArea(ring)) >= MIN_AREA,
  )
  if (!spec.box) rings = fit(rings, W, H, margin)
  let svg = ''
  for (const tolerance of TOLERANCES) {
    svg = assetSvg(spec, W, H, ringsPath(rings.map((ring) => simplifyRing(ring, tolerance))))
    if (Buffer.byteLength(svg) <= AIM_BYTES) break
  }
  return svg
}

/** `rings` scaled and centred so their box sits inside W × H with `margin` on its tighter axis. */
function fit(rings, W, H, margin) {
  const [x0, y0, x1, y1] = boxOf(rings.flat())
  const k = Math.min((W - 2 * margin) / (x1 - x0), (H - 2 * margin) / (y1 - y0))
  const dx = (W - (x1 - x0) * k) / 2
  const dy = (H - (y1 - y0) * k) / 2
  return rings.map((ring) => ring.map(([x, y]) => [(x - x0) * k + dx, (y - y0) * k + dy]))
}

function assetSvg(spec, W, H, d) {
  const meta = {
    format: 'glad-svg-asset',
    schema: 1,
    id: `symbols-map-${spec.slug}-mono-line`,
    name: spec.name,
    tags: spec.tags,
    category: 'symbols',
    style: 'mono-line',
    view: 'top',
    rig: 'none',
    ground: null,
    size: null,
    swatches: [
      { id: 'ground', color: INK },
      { id: 'outline', color: COAST_INK },
    ],
    bones: {},
    poses: {},
    author: AUTHOR,
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">` +
    `<metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${JSON.stringify(meta)}</gladoffice:asset></metadata>` +
    `<g stroke="${COAST_INK}" stroke-width="${COAST}" stroke-linejoin="round" stroke-linecap="round" data-gladoffice-swatch="outline">` +
    `<path d="${d}" fill="${INK}" fill-rule="evenodd" data-gladoffice-swatch="ground"/></g>` +
    '</svg>\n'
  )
}

function main(argv) {
  const option = (name) => {
    const i = argv.indexOf(name)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const [dataDir, outDir] = [option('--data'), option('--out')]
  if (!dataDir || !outDir) {
    console.error('usage: node tools/svg-assets/natural-earth.mjs --data <folder> --out <folder>')
    return 2
  }
  const data = readNaturalEarth(dataDir)
  mkdirSync(outDir, { recursive: true })
  let failed = 0
  for (const spec of MAPS) {
    const svg = mapSvg(spec, data)
    const file = `symbols-map-${spec.slug}-mono-line.svg`
    writeFileSync(join(outDir, file), svg)
    const result = checkAsset(svg, file)
    if (result.errors.length) failed++
    const notes = [...result.errors, ...result.warnings].map((p) => `${p.rule}: ${p.message}`)
    console.log(
      `${file} ${result.bytes} bytes ${result.errors.length ? 'FAIL' : 'PASS'}${notes.length ? `\n  ${notes.join('\n  ')}` : ''}`,
    )
  }
  return failed ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2))
