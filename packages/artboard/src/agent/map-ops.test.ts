// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { createDocument } from '../utils/factory'
import type { GroupElement } from '../types'
import { GEO } from '../map/fixtures/geo'
import { mapContext } from './map-context'
import { newMap } from '../map/build'

const doc = () => createDocument({ width: 1920, height: 1080 })
const run = (ops: unknown[], d = doc()) => applyDesignOps(d, ops, { geo: GEO })
const ok = (r: ReturnType<typeof run>) => {
  if ('failure' in r) throw new Error(JSON.stringify(r.failure))
  return r
}
const mapIn = (r: ReturnType<typeof ok>) => r.doc.pages[0]!.elements[0] as GroupElement

describe('map ops', () => {
  it('addMap adds a world map and returns its id', () => {
    const r = ok(run([{ op: 'addMap', page: 0, id: 'm' }]))
    expect(r.records[0]).toMatchObject({ op: 'addMap', created: 'm' })
    const map = mapIn(r)
    expect(map.map).toEqual({ region: 'world' })
    expect(map.width).toBe(Math.round(1920 * 0.8))
    expect(designOpCatalogBody().groups.find((g) => g.name === 'maps')!.ops).toContain(
      'addMapRoute',
    )
  })

  it('addMapPlace looks a name up offline', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm', region: 'France' },
        { op: 'addMapPlace', id: 'm', name: 'lyon' },
        { op: 'addMapPlace', id: 'm', name: 'Home', lat: 48, lon: 3 },
      ]),
    )
    expect(r.records[1]).toMatchObject({ place: { name: 'Lyon', lat: 45.76, lon: 4.84 } })
    expect(mapIn(r).map!.region).toEqual({ country: 'FRA' })
    expect(mapIn(r).map!.places!.map((p) => p.name)).toEqual(['Lyon', 'Home'])
    const missing = run([
      { op: 'addMap', page: 0, id: 'm' },
      { op: 'addMapPlace', id: 'm', name: 'Atlantis' },
    ])
    expect(JSON.stringify(missing)).toContain('No place called \\"Atlantis\\"')
  })

  it('removeMapRoute removes the route and keeps its places', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm' },
        { op: 'addMapRoute', id: 'm', from: 'Paris', to: 'Rome' },
        { op: 'removeMapRoute', id: 'm', from: 'Paris', to: 'Rome' },
      ]),
    )
    expect(mapIn(r).map!.routes).toBeUndefined()
    expect(mapIn(r).map!.places!.map((p) => p.name)).toEqual(['Paris', 'Rome'])
    const missing = run([
      { op: 'addMap', page: 0, id: 'm' },
      { op: 'removeMapRoute', id: 'm', from: 'Paris', to: 'Rome' },
    ])
    expect(JSON.stringify(missing)).toContain('the map has no route')
  })

  it('addMapRoute adds the places it needs', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm' },
        { op: 'addMapRoute', id: 'm', from: 'Paris', to: 'Rome', path: 'straight' },
      ]),
    )
    const map = mapIn(r)
    expect(map.map!.routes).toEqual([{ from: 'Paris', to: 'Rome', path: 'straight' }])
    expect(map.children.some((c) => c.name === 'Route: Paris → Rome')).toBe(true)
    const removed = ok(run([{ op: 'removeMapPlace', id: 'm', name: 'Rome' }], r.doc))
    expect(mapIn(removed).map!.routes).toBeUndefined()
  })

  it('highlightCountries takes names and ids', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm' },
        { op: 'highlightCountries', id: 'm', countries: ['italy', 'FRA'] },
        { op: 'highlightCountries', id: 'm', countries: ['France'], on: false },
      ]),
    )
    expect(mapIn(r).map!.highlights).toEqual(['ITA'])
  })

  it('camera, route style and value ops change the spec', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm' },
        { op: 'addMapRoute', id: 'm', from: 'Paris', to: 'Rome', vehicle: 'plane', arrow: true },
        { op: 'setMapRoute', id: 'm', from: 'Paris', to: 'Rome', color: '#ff0000', arrow: null },
        { op: 'addMapCameraMove', id: 'm', view: 'France', duration: 1500 },
        { op: 'addMapCameraMove', id: 'm', view: 'Rome', zoom: 12, easing: 'linear' },
        { op: 'setMapValues', id: 'm', values: { France: 3, ITA: 5, Brazil: 1 } },
        { op: 'setMapValues', id: 'm', values: { Brazil: null } },
      ]),
    )
    const spec = mapIn(r).map!
    expect(spec.routes).toEqual([{ from: 'Paris', to: 'Rome', vehicle: 'plane', color: '#ff0000' }])
    expect(spec.camera).toEqual([
      { view: 'world' },
      { view: { country: 'FRA' }, duration: 1500 },
      { view: { lat: 41.9, lon: 12.5, zoom: 12 }, easing: 'linear' },
    ])
    expect(spec.values).toEqual({ FRA: 3, ITA: 5 })
    const set = ok(run([{ op: 'setMapCamera', id: 'm', view: [0, 40, 20, 50] }], r.doc))
    expect(mapIn(set).map!.camera![0]).toEqual({ view: { bbox: [0, 40, 20, 50] } })
    const off = ok(
      run(
        [
          { op: 'setMapCamera', id: 'm', view: null },
          { op: 'setMapValues', id: 'm', values: null },
        ],
        set.doc,
      ),
    )
    expect(mapIn(off).map!.camera).toBeUndefined()
    expect(mapIn(off).map!.values).toBeUndefined()
    expect(mapIn(off).children.some((c) => c.name === 'View')).toBe(false)
    const bad = run([{ op: 'setMapRoute', id: 'm', from: 'Paris', to: 'Oslo', width: 2 }], r.doc)
    expect(JSON.stringify(bad)).toContain('no route from')
  })

  it('a camera keeps at most 16 stops, so its keyframes fit', () => {
    const ops: unknown[] = [{ op: 'addMap', page: 0, id: 'm' }]
    for (let i = 0; i < 15; i++)
      ops.push({ op: 'addMapCameraMove', id: 'm', view: i % 2 ? 'France' : 'Italy' })
    const r = ok(run(ops))
    expect(mapIn(r).map!.camera).toHaveLength(16)
    const more = run([{ op: 'addMapCameraMove', id: 'm', view: 'Brazil' }], r.doc)
    expect(JSON.stringify(more)).toContain('at most 16 stops')
  })

  it('values of countries the data does not have set no part of the scale', () => {
    const map = newMap(
      {},
      GEO,
      { region: 'world', values: { ITA: 10, FRA: 20, ZZZ: 1000 } },
      {
        width: 1920,
        height: 1080,
      },
    )
    const legend = map.children.find((c) => c.name === 'Legend') as GroupElement
    const texts = legend.children.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join(' ')
    expect(texts).toContain('20')
    expect(texts).not.toContain('1000')
  })

  it('a map op without the data is refused with the reason', () => {
    const r = applyDesignOps(doc(), [{ op: 'addMap', page: 0 }], {})
    expect(JSON.stringify(r)).toContain('The map data could not be loaded')
  })

  it('the host loads the data only for a batch with map ops', async () => {
    const read = async (file: string) => {
      throw new Error(file)
    }
    expect(await mapContext([{ op: 'addElement' }], doc(), read)).toEqual({})
    expect(await mapContext([{ op: 'addMap' }], doc(), read)).toEqual({})
  })

  it('a map op that leaves the box off the page warns', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm', x: 100, y: 100, width: 1200 },
        { op: 'setMap', id: 'm', region: 'France' },
      ]),
    )
    expect(r.records.every((rec) => !rec.warnings)).toBe(true)
    const off = ok(
      run([
        { op: 'addMap', page: 0, id: 'm', x: 100, y: -300, width: 1200 },
        { op: 'addMapPlace', id: 'm', name: 'Paris' },
      ]),
    )
    for (const rec of off.records) expect(rec.warnings?.join(' ')).toContain('reaches off the page')
  })

  it('a map that covers the whole page does not warn', () => {
    const r = ok(
      run([
        { op: 'addMap', page: 0, id: 'm', x: -240, y: -40, width: 2400 },
        { op: 'addMapPlace', id: 'm', name: 'Paris' },
      ]),
    )
    const map = mapIn(r)
    expect(map.y + map.height).toBeGreaterThan(1080)
    expect(r.records.every((rec) => !rec.warnings)).toBe(true)
  })
})
