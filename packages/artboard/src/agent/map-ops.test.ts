// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { createDocument } from '../utils/factory'
import type { GroupElement } from '../types'
import { GEO } from '../map/fixtures/geo'
import { mapContext } from './map-context'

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
})
