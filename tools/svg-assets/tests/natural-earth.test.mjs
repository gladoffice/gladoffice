// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14, Map outlines: the shapefile reader, the trace and the maps,
// on small shapefiles written here (the Natural Earth download is not in the repository).
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { mapSvg, readNaturalEarth } from '../natural-earth.mjs'
import { makeGrid, ringArea, traceCells } from '../lib/outline.mjs'
import { readDbf, readShp } from '../lib/shapefile.mjs'
import { checkAsset } from '../lib/rules.mjs'

const dirs = []
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** A polygon shapefile of `records`, each a list of rings of [x, y]. */
function shp(records) {
  const bodies = records.map((rings) => {
    const points = rings.flat()
    const body = Buffer.alloc(44 + 4 * rings.length + 16 * points.length)
    body.writeInt32LE(5, 0)
    body.writeInt32LE(rings.length, 36)
    body.writeInt32LE(points.length, 40)
    let start = 0
    rings.forEach((ring, i) => {
      body.writeInt32LE(start, 44 + 4 * i)
      start += ring.length
    })
    points.forEach(([x, y], i) => {
      body.writeDoubleLE(x, 44 + 4 * rings.length + 16 * i)
      body.writeDoubleLE(y, 44 + 4 * rings.length + 16 * i + 8)
    })
    const header = Buffer.alloc(8)
    header.writeInt32BE(body.length / 2, 4)
    return Buffer.concat([header, body])
  })
  const head = Buffer.alloc(100)
  head.writeInt32BE(9994, 0)
  head.writeInt32BE((100 + bodies.reduce((n, b) => n + b.length, 0)) / 2, 24)
  head.writeInt32LE(1000, 28)
  head.writeInt32LE(5, 32)
  return Buffer.concat([head, ...bodies])
}

/** A dBASE file of string fields (each `bytes` wide) and `rows`. */
function dbf(fields, rows) {
  const recordBytes = 1 + fields.reduce((n, f) => n + f.bytes, 0)
  const headerBytes = 32 + 32 * fields.length + 1
  const out = Buffer.alloc(headerBytes + recordBytes * rows.length + 1, 0x20)
  out.fill(0, 0, headerBytes)
  out.writeUInt8(3, 0)
  out.writeUInt32LE(rows.length, 4)
  out.writeUInt16LE(headerBytes, 8)
  out.writeUInt16LE(recordBytes, 10)
  fields.forEach(({ name, bytes }, i) => {
    out.write(name, 32 + 32 * i, 'latin1')
    out.write('C', 32 + 32 * i + 11, 'latin1')
    out.writeUInt8(bytes, 32 + 32 * i + 16)
  })
  out.writeUInt8(0x0d, headerBytes - 1)
  rows.forEach((row, r) => {
    let at = headerBytes + r * recordBytes + 1
    for (const { name, bytes } of fields) {
      out.write(String(row[name] ?? '').padEnd(bytes), at, bytes, 'utf8')
      at += bytes
    }
  })
  out.writeUInt8(0x1a, out.length - 1)
  return out
}

/** A clockwise lon/lat square (shapefile outer rings are clockwise). */
const square = (w, s, e, n) => [
  [w, s],
  [w, n],
  [e, n],
  [e, s],
  [w, s],
]

/** A download folder with two land squares and their two continent areas. */
function download() {
  const dir = mkdtempSync(join(tmpdir(), 'natural-earth-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'ne_50m_land'))
  writeFileSync(
    join(dir, 'ne_50m_land', 'ne_50m_land.shp'),
    shp([[square(-20, -20, 20, 20)], [square(30, -10, 50, 10)]]),
  )
  const regions = join(dir, 'ne_110m_geography_regions_polys')
  mkdirSync(regions)
  writeFileSync(
    join(regions, 'ne_110m_geography_regions_polys.shp'),
    shp([[square(-25, -25, 25, 25)], [square(28, -12, 52, 12)]]),
  )
  const fields = [
    { name: 'FEATURECLA', bytes: 16 },
    { name: 'REGION', bytes: 16 },
  ]
  writeFileSync(
    join(regions, 'ne_110m_geography_regions_polys.dbf'),
    dbf(fields, [
      { FEATURECLA: 'Continent', REGION: 'Alpha' },
      { FEATURECLA: 'Continent', REGION: 'Beta' },
    ]),
  )
  return dir
}

const moves = (svg) => (/ d="([^"]+)"/.exec(svg)[1].match(/M/g) ?? []).length

test('the shapefile reader reads polygon rings and dBASE fields', () => {
  const records = readShp(
    shp([[square(0, 0, 2, 1), square(0.5, 0.2, 1, 0.8)], [square(5, 5, 6, 6)]]),
  )
  assert.equal(records.length, 2)
  assert.equal(records[0].rings.length, 2)
  assert.deepEqual(records[1].rings[0][2], [6, 6])
  const rows = readDbf(dbf([{ name: 'NAME', bytes: 12 }], [{ NAME: 'Océanie' }, { NAME: 'B' }]))
  assert.deepEqual(rows, [{ NAME: 'Océanie' }, { NAME: 'B' }])
})

test('the shapefile reader refuses a record that runs past the file', () => {
  const whole = shp([[square(0, 0, 1, 1)]])
  assert.throws(() => readShp(whole.subarray(0, whole.length - 8)), /runs past the file/)
  assert.throws(() => readShp(Buffer.alloc(100)), /not a shapefile/)
})

test('traced cells give one ring per area and keep diagonal neighbours apart', () => {
  // Two cells touching at a corner, and a 3 × 3 block with a hole.
  const grid = makeGrid(0, 0, 7, 3, 1)
  const set = (x, y) => (grid.cells[y * 7 + x] = 1)
  set(0, 0)
  set(1, 1)
  for (let x = 4; x < 7; x++) for (let y = 0; y < 3; y++) if (x !== 5 || y !== 1) set(x, y)
  const rings = traceCells(grid)
  assert.equal(rings.length, 4)
  const areas = rings.map(ringArea).sort((a, b) => a - b)
  assert.deepEqual(areas, [-1, 1, 1, 9])
  for (const ring of rings) assert.equal(ring.length, 4)
})

test('a continent map keeps only its own land and passes the checker without warnings', () => {
  const data = readNaturalEarth(download())
  const spec = {
    slug: 'alpha',
    name: 'Map of Alpha',
    tags: ['map', 'alpha', 'geography'],
    continent: 'Alpha',
    centre: [0, 0],
  }
  const svg = mapSvg(spec, data, { cells: 1 }) // a coarse trace keeps the test quick
  const result = checkAsset(svg, 'symbols-map-alpha-mono-line.svg')
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.warnings, [])
  assert.equal(moves(svg), 1)
  assert.equal(result.meta.author, 'GladOffice (Natural Earth data)')
  assert.match(svg, /viewBox="0 0 (1000 \d+|\d+ 1000)"/)
})

test('a recolour of the land leaves the coastline: the ground and outline swatches differ', () => {
  const data = readNaturalEarth(download())
  const spec = {
    slug: 'alpha',
    name: 'Map of Alpha',
    tags: ['map'],
    continent: 'Alpha',
    centre: [0, 0],
  }
  const { meta } = checkAsset(mapSvg(spec, data, { cells: 1 }), 'symbols-map-alpha-mono-line.svg')
  const colour = (id) => meta.swatches.find((swatch) => swatch.id === id).color.toLowerCase()
  assert.notEqual(colour('ground'), colour('outline'))
})

test('a framed region map cuts the land at its frame and passes the checker without warnings', () => {
  const data = readNaturalEarth(download())
  const spec = {
    slug: 'frame',
    name: 'Map of a frame',
    tags: ['map', 'frame', 'geography'],
    box: [-10, -30, 40, 30],
  }
  const svg = mapSvg(spec, data, { cells: 1 })
  const result = checkAsset(svg, 'symbols-map-frame-mono-line.svg')
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.warnings, [])
  assert.equal(moves(svg), 2)
  // The first square is cut at the frame's west edge, inside the 4-unit margin.
  const xs = [...svg.matchAll(/M(\d+) /g)].map((m) => Number(m[1]))
  assert.ok(Math.min(...xs) <= 6, `cut at ${Math.min(...xs)}`)
})
