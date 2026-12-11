// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { buildTimeline } from '../animation/timeline'
import { createDocument } from '../utils/factory'
import type { ArtboardDocument, GroupElement, ShapeElement } from '../types'
import { createMap, newMap, rebuildMap } from './build'
import { GEO } from './fixtures/geo'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import { mixColors } from '../utils/color'

const names = (g: GroupElement) => g.children.map((c) => c.name)
const part = (g: GroupElement, name: string) => g.children.find((c) => c.name === name)!

function tripMap(doc: Pick<ArtboardDocument, 'theme'> = {}) {
  return createMap(
    doc,
    GEO,
    {
      region: 'world',
      places: [
        { name: 'Paris', lat: 48.86, lon: 2.35 },
        { name: 'Rome', lat: 41.9, lon: 12.5 },
        { name: 'Lyon', lat: 45.76, lon: 4.84 },
      ],
      routes: [{ from: 'Paris', to: 'Rome' }],
      highlights: ['ITA'],
    },
    { x: 100, y: 50, width: 1000, height: 500 },
  )
}

describe('map parts', () => {
  it('a world map is a group of water, land and its places', () => {
    const map = tripMap()
    // a new map takes equal earth's aspect, 1% more on each side both ways
    const fresh = newMap({}, GEO, { region: 'world' }, { width: 1920, height: 1080 })
    expect(fresh.width / fresh.height).toBeCloseTo(2.0546, 1)
    expect(names(map)).toEqual([
      'Water',
      'Land',
      'Highlight: Italy',
      'Route: Paris → Rome',
      'Marker: Paris',
      'Marker: Rome',
      'Marker: Lyon',
      'Label: Paris',
      'Label: Rome',
      // at world scale Lyon's label has no free place beside Paris and Rome: its marker stays
    ])
    const land = part(map, 'Land') as ShapeElement
    expect(land.path).toMatch(/^M[\d.]+ [\d.]+L/)
    expect(land.fillRule).toBe('evenodd')
    // equal earth's water is the world's rounded edge, not the box
    expect((part(map, 'Water') as ShapeElement).path!.length).toBeGreaterThan(200)
    // Paris is left of and above Rome
    const paris = part(map, 'Marker: Paris')
    const rome = part(map, 'Marker: Rome')
    expect(paris.x).toBeLessThan(rome.x)
    expect(paris.y).toBeLessThan(rome.y)
  })

  it('a country map is clipped to its box', () => {
    const map = createMap(
      {},
      GEO,
      { region: { country: 'FRA' }, states: true },
      {
        x: 0,
        y: 0,
        width: 800,
        height: 800,
      },
    )
    // France's box with 8% around it, in mercator: wider than tall
    const fresh = newMap({}, GEO, { region: { country: 'FRA' } }, { width: 800, height: 800 })
    expect(fresh.width / fresh.height).toBeGreaterThan(1)
    const land = part(map, 'Land') as ShapeElement
    const numbers = land.path!.match(/-?[\d.]+/g)!.map(Number)
    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...numbers)).toBeLessThanOrEqual(100)
    expect(names(map)).toContain('States')
  })

  it('the map colours follow the theme', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.theme = {
      colors: {
        dk1: '#111111',
        lt1: '#fafafa',
        dk2: '#222222',
        lt2: '#cce0ff',
        accent1: '#ff0000',
        accent2: '#00aa00',
        accent3: '#000001',
        accent4: '#000002',
        accent5: '#000003',
        accent6: '#000004',
        hlink: '#000005',
        folHlink: '#000006',
      },
      fonts: { major: 'Inter', minor: 'Roboto' },
    }
    const map = tripMap(doc)
    // the water is the first accent, light
    expect((part(map, 'Water') as ShapeElement).fill).toBe(mixColors('#ff0000', '#fafafa', 0.82))
    expect((part(map, 'Highlight: Italy') as ShapeElement).fill).toBe('#ff0000')
    expect((part(map, 'Route: Paris → Rome') as ShapeElement).stroke).toBe('#00aa00')
    expect(part(map, 'Label: Paris')).toMatchObject({ color: '#111111', fontFamily: 'Roboto' })
    map.map!.colors = { land: '#123456' }
    rebuildMap(doc, map, GEO)
    expect((part(map, 'Land') as ShapeElement).fill).toBe('#123456')
    // a label font set by a restyle or a template stays through a rebuild
    for (const c of map.children) if (c.type === 'text') c.fontFamily = 'Lora'
    map.map!.places!.push({ name: 'Cairo', lat: 30.04, lon: 31.24 })
    rebuildMap(doc, map, GEO)
    expect(part(map, 'Label: Cairo')).toMatchObject({ fontFamily: 'Lora' })
  })
})

describe('map animations', () => {
  it('a highlight fades in, a route draws and its end pops when the head arrives', () => {
    const map = tripMap()
    const route = part(map, 'Route: Paris → Rome')
    expect(part(map, 'Highlight: Italy').animation?.effect).toBe('fade')
    expect(route.animation).toMatchObject({ effect: 'route-draw', trigger: 'auto' })
    expect(route.animation!.duration).toBeGreaterThanOrEqual(1200)
    expect(part(map, 'Marker: Rome').animation).toMatchObject({
      effect: 'scale-in',
      sync: route.id,
    })
    expect(part(map, 'Label: Rome').animation?.sync).toBe(part(map, 'Marker: Rome').id)
    // the timeline plays Rome's marker after the route starts, Paris's before it
    const doc = createDocument({ width: 1200, height: 700 })
    doc.pages[0]!.elements = [map]
    const starts = new Map<string, number>()
    let at = 0
    for (const s of buildTimeline(doc.pages[0]!).auto) {
      at += s.delay
      if (!starts.has(s.id)) starts.set(s.id, at)
    }
    const start = (id: string) => starts.get(id)!
    expect(start(part(map, 'Marker: Paris').id)).toBeLessThan(start(route.id))
    expect(start(part(map, 'Marker: Rome').id)).toBeGreaterThan(start(route.id))
  })

  it("a rebuild keeps a part's id, animations and time", () => {
    const map = tripMap()
    const paris = part(map, 'Marker: Paris')
    paris.animation = { ...paris.animation!, effect: 'drop', duration: 900 }
    paris.time = { start: 500 }
    map.children.push({ ...part(map, 'Label: Lyon'), id: 'mine', name: 'My note' })
    map.map!.places!.push({ name: 'Brasília', lat: -15.8, lon: -47.9 })
    rebuildMap({}, map, GEO)
    const kept = part(map, 'Marker: Paris')
    expect(kept.id).toBe(paris.id)
    expect(kept.animation).toMatchObject({ effect: 'drop', duration: 900 })
    expect(kept.time).toEqual({ start: 500 })
    const orders = map.children.flatMap((c) => (c.animation ? [c.animation.order] : []))
    expect(part(map, 'Marker: Brasília').animation!.order).toBe(Math.max(...orders) - 1)
    expect(map.children.at(-1)!.name).toBe('My note')
  })
})

describe('map files and pictures', () => {
  it('a map survives save and reopen', () => {
    const doc = createDocument({ width: 1200, height: 700 })
    doc.pages[0]!.elements = [tripMap()]
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0]!.elements[0]).toEqual(doc.pages[0]!.elements[0])
  })

  it('a malformed map spec is cleaned and the group kept', () => {
    const doc = createDocument({ width: 1200, height: 700 })
    const map = tripMap()
    ;(map.map as unknown as Record<string, unknown>).places = [
      { name: 'Paris', lat: 48.86, lon: 2.35 },
      { name: 'Nowhere', lat: 200, lon: 0 },
    ]
    doc.pages[0]!.elements = [map]
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0] as GroupElement
    expect(back.map!.places).toEqual([{ name: 'Paris', lat: 48.86, lon: 2.35 }])
    // its route to Rome, no longer a place, goes
    expect(back.map!.routes).toBeUndefined()
    ;(map.map as unknown as Record<string, unknown>).region = 'mars'
    const gone = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0] as GroupElement
    expect(gone.map).toBeUndefined()
    expect(gone.children.length).toBe(map.children.length)
  })

  it("the render draws a map's parts", () => {
    const doc = createDocument({ width: 1200, height: 700 })
    doc.pages[0]!.elements = [tripMap()]
    const svg = pageToSvg(doc, 0)
    expect(svg).toContain('Paris')
    expect(svg.match(/<path/g)!.length).toBeGreaterThanOrEqual(5)
  })
})
