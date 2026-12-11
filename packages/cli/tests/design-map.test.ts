// SPDX-License-Identifier: Apache-2.0
// Maps through the CLI (docs/spec/map-element.md, 5): the ops read the geo pack's files from
// GLADOFFICE_GEO_DIR (here a small stand-in), `design read` lists the map, `render` draws it.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

const square = (w: number, s: number, e: number, n: number) => [
  w * 100,
  s * 100,
  (e - w) * 100,
  0,
  0,
  (n - s) * 100,
  (w - e) * 100,
  0,
  0,
  (s - n) * 100,
]

function geoDir(): string {
  const dir = join(tempDir(), 'geo')
  mkdirSync(dir)
  const file = (name: string, body: object) =>
    writeFileSync(join(dir, name), JSON.stringify({ v: 1, q: 100, source: 'test', ...body }))
  file('countries.json', {
    countries: [
      {
        id: 'FRA',
        a2: 'FR',
        name: 'France',
        names: [],
        label: [2, 47],
        rings: [square(-4, 43, 8, 51)],
      },
      {
        id: 'ITA',
        a2: 'IT',
        name: 'Italy',
        names: [],
        label: [12, 43],
        rings: [square(7, 37, 18, 47)],
      },
    ],
  })
  file('places.json', {
    places: [
      ['Paris', 0, 'FRA', 4886, 235, 11000000],
      ['Rome', 0, 'ITA', 4190, 1250, 3300000],
    ],
  })
  file('admin1.json', { regions: [] })
  return dir
}

describe('maps in the CLI', () => {
  it.skipIf(!findBrowser())(
    'the CLI adds a map with a route and renders it',
    async () => {
      const env = { ...process.env, GLADOFFICE_GEO_DIR: geoDir() }
      const dir = tempDir()
      const file = join(dir, 'map.glad')
      const made = await run(['design', 'create', '--blank', '1280x720', '--out', file, '--json'])
      expect(made.code, made.stdout).toBe(0)
      const ops = join(dir, 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([
          { op: 'addMap', page: 0, id: 'map', region: 'world' },
          { op: 'addMapRoute', id: 'map', from: 'Paris', to: 'Rome' },
          { op: 'highlightCountries', id: 'map', countries: ['Italy'] },
        ]),
      )
      const applied = await run(['design', 'apply', file, '--ops', ops, '--json'], { env })
      expect(applied.code, applied.stdout).toBe(0)
      const read = await run(['design', 'read', file, '--json'], { env })
      expect(read.stdout).toMatch(/"highlights":\s*\[\s*"ITA"/)
      expect(read.stdout).toContain('Route: Paris → Rome')
      const shot = await run(['render', file, '--out', join(dir, 'shots'), '--json'], { env })
      expect(shot.code, shot.stdout).toBe(0)
      expect(existsSync(shot.json().detail.files[0].path)).toBe(true)
    },
    // three CLI runs and a browser render: slow on a loaded machine
    300_000,
  )

  it.skipIf(!findBrowser())(
    'the CLI flies the camera and renders a vehicle',
    async () => {
      const env = { ...process.env, GLADOFFICE_GEO_DIR: geoDir() }
      const dir = tempDir()
      const file = join(dir, 'flight.glad')
      const made = await run(['design', 'create', '--blank', '1280x720', '--out', file, '--json'])
      expect(made.code, made.stdout).toBe(0)
      const ops = join(dir, 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([
          { op: 'addMap', page: 0, id: 'map', region: 'world' },
          { op: 'addMapRoute', id: 'map', from: 'Paris', to: 'Rome', vehicle: 'plane' },
          { op: 'addMapCameraMove', id: 'map', view: 'France', duration: 1500 },
          { op: 'setMapValues', id: 'map', values: { France: 2, Italy: 5 } },
        ]),
      )
      const applied = await run(['design', 'apply', file, '--ops', ops, '--json'], { env })
      expect(applied.code, applied.stdout).toBe(0)
      const read = await run(['design', 'read', file, '--json'], { env })
      expect(read.stdout).toContain('Vehicle: Paris → Rome')
      expect(read.stdout).toMatch(/"camera":/)
      const shot = await run(['render', file, '--out', join(dir, 'shots'), '--json'], { env })
      expect(shot.code, shot.stdout).toBe(0)
      expect(existsSync(shot.json().detail.files[0].path)).toBe(true)
    },
    300_000,
  )
})
