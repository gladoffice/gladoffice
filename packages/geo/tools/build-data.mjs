#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Writes the geo pack's files (docs/spec/map-element.md, 1) from Natural Earth's GeoJSON:
//   node packages/geo/tools/build-data.mjs --from <folder> [--out <folder>]
// <folder> holds ne_50m_admin_0_countries, ne_10m_admin_1_states_provinces and
// ne_10m_populated_places_simple (.geojson) and VERSION, from nvkelso/natural-earth-vector.
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFileUnshared } from '../../../tools/packs/unshared.mjs'
import { simplify } from '../src/simplify.ts'

const Q = 100
const arg = (name) => {
  const at = process.argv.indexOf(name)
  return at > 0 ? process.argv[at + 1] : undefined
}
const from = arg('--from')
if (!from) {
  console.error('usage: build-data.mjs --from <folder of Natural Earth GeoJSON> [--out <folder>]')
  process.exit(2)
}
const out = resolve(arg('--out') ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'files'))
const read = (name) => JSON.parse(readFileSync(join(from, `${name}.geojson`), 'utf8')).features
const version = readFileSync(join(from, 'VERSION'), 'utf8').trim()

/** a ring as [lon0, lat0, dlon, dlat, …] in 1/Q degrees; null when under 3 points */
function packRing(ring, tolerance) {
  const pts = simplify(ring, tolerance).map(([x, y]) => [Math.round(x * Q), Math.round(y * Q)])
  const out = []
  let px = 0
  let py = 0
  let n = 0
  for (const [x, y] of pts) {
    if (n && x === px && y === py) continue
    out.push(n ? x - px : x, n ? y - py : y)
    px = x
    py = y
    n++
  }
  return n >= 4 ? out : null
}

const ringsOf = (geometry, tolerance) => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons
    .flat()
    .map((ring) => packRing(ring, tolerance))
    .filter(Boolean)
}

const code = (value) => (typeof value === 'string' && value !== '-99' ? value : '')

const countries = read('ne_50m_admin_0_countries').map(({ properties: p, geometry }) => {
  const name = p.NAME
  const names = [
    ...new Set([p.NAME_LONG, p.FORMAL_EN, p.ADMIN, p.NAME_EN, p.ABBREV, p.NAME_ALT]),
  ].filter((n) => typeof n === 'string' && n && n !== name)
  return {
    id: p.ADM0_A3,
    a2: code(p.ISO_A2) || code(p.ISO_A2_EH),
    name,
    names,
    label: [Math.round(p.LABEL_X * Q) / Q, Math.round(p.LABEL_Y * Q) / Q],
    rings: ringsOf(geometry, 0.01),
  }
})

const regions = read('ne_10m_admin_1_states_provinces')
  .map(({ properties: p, geometry }) => ({
    c: p.adm0_a3,
    name: p.name_en || p.name,
    rings: geometry ? ringsOf(geometry, 0.03) : [],
  }))
  .filter((r) => r.rings.length)

const places = read('ne_10m_populated_places_simple')
  .map(({ properties: p }) => [
    p.name,
    p.nameascii && p.nameascii !== p.name ? p.nameascii : 0,
    p.adm0_a3,
    Math.round(p.latitude * Q),
    Math.round(p.longitude * Q),
    p.pop_max,
  ])
  .sort((a, b) => b[5] - a[5])

const source = (file) => `Natural Earth ${version}, ${file} (public domain)`
mkdirSync(out, { recursive: true })
const write = (name, data) => {
  const text = JSON.stringify({ v: 1, q: Q, ...data })
  writeFileUnshared(join(out, name), text)
  console.log(`${name}: ${(text.length / 1024).toFixed(0)} KiB`)
}
write('countries.json', { source: source('1:50m admin 0 countries'), countries })
write('admin1.json', { source: source('1:10m admin 1 states and provinces'), regions })
write('places.json', { source: source('1:10m populated places simple'), places })
