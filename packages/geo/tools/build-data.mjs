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

// The globe's rule for disputed areas (ASSET-MODIFICATIONS.md, Globe places; owner-approved):
// Somaliland and Northern Cyprus are parts of Somalia and Cyprus, Siachen is land of no
// country, and the display names are the globe's neutral short ones, Natural Earth's kept
// as search names.
const MERGED = { SOL: 'SOM', CYN: 'CYP' }
const NO_COUNTRY = new Set(['KAS'])
const owner = (id) => MERGED[id] ?? id
const GLOBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../artboard/src/fly-through/space/places.ts',
)
const globe = [
  ...readFileSync(GLOBE, 'utf8').matchAll(
    /\{ name: (['"])(.+?)\1, type: 'region'(?:, aliases: \[(.*?)\])?/g,
  ),
].map((m) => ({
  name: m[2],
  aliases: [...(m[3] ?? '').matchAll(/(['"])(.+?)\1/g)].map((a) => a[2]),
}))

const land = []
const byId = new Map()
// the merged parts after the countries they join
const admin0 = read('ne_50m_admin_0_countries').sort(
  (a, b) => Number(a.properties.ADM0_A3 in MERGED) - Number(b.properties.ADM0_A3 in MERGED),
)
for (const { properties: p, geometry } of admin0) {
  const rings = ringsOf(geometry, 0.01)
  if (NO_COUNTRY.has(p.ADM0_A3)) {
    land.push(...rings)
    continue
  }
  const into = byId.get(owner(p.ADM0_A3))
  if (into) {
    into.rings.push(...rings)
    continue
  }
  const own = [p.NAME, p.NAME_LONG, p.FORMAL_EN, p.ADMIN, p.NAME_EN, p.ABBREV, p.NAME_ALT]
  const neutral = globe.find((g) => own.includes(g.name) || g.aliases.some((a) => own.includes(a)))
  const name = neutral?.name ?? p.NAME
  const names = [...new Set([...own, ...(neutral?.aliases ?? [])])].filter(
    (n) => typeof n === 'string' && n && n !== name,
  )
  byId.set(owner(p.ADM0_A3), {
    id: owner(p.ADM0_A3),
    a2: code(p.ISO_A2) || code(p.ISO_A2_EH),
    name,
    names,
    label: [Math.round(p.LABEL_X * Q) / Q, Math.round(p.LABEL_Y * Q) / Q],
    rings,
  })
}
const countries = [...byId.values()]

const regions = read('ne_10m_admin_1_states_provinces')
  .map(({ properties: p, geometry }) => ({
    c: owner(p.adm0_a3),
    name: p.name_en || p.name,
    rings: geometry ? ringsOf(geometry, 0.03) : [],
  }))
  .filter((r) => r.rings.length)

const places = read('ne_10m_populated_places_simple')
  .map(({ properties: p }) => [
    p.name,
    p.nameascii && p.nameascii !== p.name ? p.nameascii : 0,
    owner(p.adm0_a3),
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
write('countries.json', { source: source('1:50m admin 0 countries'), countries, land })
write('admin1.json', { source: source('1:10m admin 1 states and provinces'), regions })
write('places.json', { source: source('1:10m populated places simple'), places })
