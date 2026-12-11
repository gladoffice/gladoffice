// SPDX-License-Identifier: Apache-2.0
// The full map (docs/spec/map-element.md, 7): camera, vehicles, route styles, values.
import { describe, expect, it } from 'vitest'
import { createDocument } from '../utils/factory'
import type { CanvasElement, GroupElement, ImageElement, ShapeElement, TextElement } from '../types'
import { createMap, mapColors, rebuildMap } from './build'
import { GEO } from './fixtures/geo'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { themeOf } from '../utils/theme'
import { contrastRatio, mixColors } from '../utils/color'
import { buildTimeline } from '../animation/timeline-build'
import { sampleTimeline } from '../animation/sample'

const framesOf = (map: GroupElement, t: number) => {
  const doc = createDocument({ width: 1000, height: 500 })
  doc.pages[0]!.elements = [map]
  return sampleTimeline(buildTimeline(doc.pages[0]!), t)
}

const all = (g: GroupElement): CanvasElement[] =>
  g.children.flatMap((c) => (c.type === 'group' && c.name === 'View' ? [c, ...c.children] : [c]))
const part = (g: GroupElement, name: string) => all(g).find((c) => c.name === name)!

const trip = (more: object = {}) =>
  createMap(
    {},
    GEO,
    {
      region: 'world',
      places: [
        { name: 'Paris', lat: 48.86, lon: 2.35 },
        { name: 'Rome', lat: 41.9, lon: 12.5 },
      ],
      routes: [{ from: 'Paris', to: 'Rome' }],
      ...more,
    },
    { x: 0, y: 0, width: 1000, height: 500 },
  )

describe('the full map', () => {
  it('a camera puts the parts in a clipped View group that zooms to its stops', () => {
    const map = trip({
      camera: [
        { view: 'world' },
        { view: { country: 'FRA' }, at: 500, duration: 2000, easing: 'linear' },
        { view: { lat: 41.9, lon: 12.5, zoom: 20 }, duration: 1000 },
      ],
    })
    expect(map.clipShape).toEqual({ inset: [0, 0, 0, 0] })
    const view = map.children[0] as GroupElement
    expect(view).toMatchObject({ type: 'group', name: 'View', x: 0, y: 0, width: 1000 })
    expect(view.children.map((c) => c.name)).toContain('Route: Paris → Rome')
    const a = view.animation!
    expect(a).toMatchObject({ effect: 'keyframes', trigger: 'auto', delay: 0 })
    // the second move starts 500 ms after the first ends
    expect(a.duration).toBe(500 + 2000 + 500 + 1000)
    const kf = JSON.parse(a.params!.kf as string) as {
      offset: number
      scale: number
      x: number
      y: number
    }[]
    expect(kf[0]).toMatchObject({ offset: 0, scale: 1, x: 0, y: 0 })
    const last = kf.at(-1)!
    expect(last.offset).toBe(1)
    expect(last.scale).toBeCloseTo(20, 1)
    // Rome ends at the map's centre: its point moved by the scale about the centre
    const rome = part(map, 'Marker: Rome')
    const cx = rome.x + rome.width / 2
    expect(500 + (cx - 500) * last.scale + last.x).toBeCloseTo(500, 0)
    // France in the middle: zoomed in, less than on Rome
    const mid = kf.find((k) => k.offset === 2500 / a.duration)!
    expect(mid.scale).toBeGreaterThan(2)
    expect(mid.scale).toBeLessThan(last.scale)
    // the view's step comes before the parts' first
    const orders = all(map).flatMap((c) => (c !== view && c.animation ? [c.animation.order] : []))
    expect(a.order).toBeLessThan(Math.min(...orders))
    // without a camera: no View, no clip, the same part ids
    const routeId = part(map, 'Route: Paris → Rome').id
    delete map.map!.camera
    rebuildMap({}, map, GEO)
    expect(map.children.some((c) => c.name === 'View')).toBe(false)
    expect(map.clipShape).toBeUndefined()
    expect(part(map, 'Route: Paris → Rome').id).toBe(routeId)
  })

  it('a vehicle rides its route with a synced path step', () => {
    const map = trip({ routes: [{ from: 'Paris', to: 'Rome', vehicle: 'plane' }] })
    const route = part(map, 'Route: Paris → Rome')
    const plane = part(map, 'Vehicle: Paris → Rome') as ImageElement
    expect(plane.type).toBe('image')
    expect(plane.generated).toMatchObject({ kind: 'icon', name: 'plane' })
    expect(plane.src).toMatch(/^data:image\/svg\+xml/)
    expect(route.animation!.params).toMatchObject({ follower: 'none' })
    expect(plane.animation).toMatchObject({
      effect: 'path',
      sync: route.id,
      duration: route.animation!.duration,
      easing: 'glide',
      params: { orient: true, facing: -45 },
    })
    // the path ends at Rome, from the plane's centre on Paris
    const end = plane.animation!.path!.match(/(-?[\d.]+) (-?[\d.]+)$/)!.map(Number)
    const rome = part(map, 'Marker: Rome')
    expect(plane.x + plane.width / 2 + end[1]!).toBeCloseTo(rome.x + rome.width / 2, -1)
    expect(plane.y + plane.height / 2 + end[2]!).toBeCloseTo(rome.y + rome.height / 2, -1)
    // a car stays upright
    map.map!.routes![0]!.vehicle = 'car'
    rebuildMap({}, map, GEO)
    expect(part(map, 'Vehicle: Paris → Rome').animation!.params).toBeUndefined()
  })

  it('markers, labels, arrows and vehicles keep their size on screen while the camera zooms', () => {
    const map = trip({
      routes: [{ from: 'Paris', to: 'Rome', vehicle: 'plane', arrow: true }],
      camera: [{ view: 'world' }, { view: { lat: 41.9, lon: 12.5, zoom: 6 }, at: 3500 }],
    })
    const view = map.children[0] as GroupElement
    const kf = JSON.parse(view.animation!.params!.kf as string) as { scale: number }[]
    const most = Math.max(...kf.map((k) => k.scale))
    expect(most).toBeGreaterThan(5)
    // the end's label still waits for its marker, not for the camera's step on it
    expect(framesOf(map, 100).get(part(map, 'Label: Rome').id)!.visible).toBe(false)
    const names = ['Marker: Rome', 'Label: Rome', 'Arrow: Paris → Rome', 'Vehicle: Paris → Rome']
    for (const t of [3500, 4000, 4600, 5200, 7000]) {
      const at = framesOf(map, t)
      const s = at.get(view.id)?.scale ?? 1
      for (const name of names) {
        const own = at.get(part(map, name).id)?.scale ?? 1
        expect(s * own, `${name} at ${t}`).toBeCloseTo(1, 2)
      }
      // the label scales about its marker, so it stays beside it
      const label = part(map, 'Label: Rome')
      const marker = part(map, 'Marker: Rome')
      const st = at.get(label.id)!
      const [lx, ly] = [label.x + label.width / 2, label.y + label.height / 2]
      const [mx, my] = [marker.x + marker.width / 2, marker.y + marker.height / 2]
      const k = st.scale ?? 1
      expect(lx + k * (mx - lx) + (st.x ?? 0)).toBeCloseTo(mx, 0)
      expect(ly + k * (my - ly) + (st.y ?? 0)).toBeCloseTo(my, 0)
    }
    // strokes cannot follow: the route's width is divided by the zoom's square root
    const route = part(map, 'Route: Paris → Rome') as ShapeElement
    expect(route.strokeWidth).toBeCloseTo(4 / Math.sqrt(most), 1)
    // the vehicle, which keeps its size, matches the route as drawn zoomed in
    expect(part(map, 'Vehicle: Paris → Rome').width).toBeCloseTo(24 * Math.sqrt(most), 0)
    // a rebuild makes the steps again, never twice
    rebuildMap({}, map, GEO)
    expect(part(map, 'Marker: Rome').animations).toHaveLength(1)
  })

  it('a vehicle is hidden until its route starts', () => {
    const map = trip({ routes: [{ from: 'Paris', to: 'Rome', vehicle: 'ship', delay: 1500 }] })
    const ship = part(map, 'Vehicle: Paris → Rome')
    expect(framesOf(map, 100).get(ship.id)!.visible).toBe(false)
    expect(framesOf(map, 8000).get(ship.id)!.visible).toBe(true)
  })

  it('a route keeps its own colour, width, dashes, arrow and timing', () => {
    const map = trip({
      places: [
        { name: 'Paris', lat: 48.86, lon: 2.35 },
        { name: 'Rome', lat: 41.9, lon: 12.5 },
        { name: 'Cairo', lat: 30.04, lon: 31.24 },
      ],
      routes: [
        { from: 'Paris', to: 'Rome', color: '#ff0000', width: 7, dash: 'dashed', arrow: true },
        { from: 'Rome', to: 'Cairo', duration: 4000, delay: 1000 },
      ],
    })
    const first = part(map, 'Route: Paris → Rome') as ShapeElement
    expect(first).toMatchObject({ stroke: '#ff0000', strokeWidth: 7, strokeStyle: 'dashed' })
    const arrow = part(map, 'Arrow: Paris → Rome') as ShapeElement
    expect(arrow).toMatchObject({ type: 'shape', fill: '#ff0000' })
    expect(arrow.animation).toMatchObject({ effect: 'scale-in', sync: first.id })
    const second = part(map, 'Route: Rome → Cairo') as ShapeElement
    expect(second.stroke).not.toBe('#ff0000')
    expect(second.animation).toMatchObject({ duration: 4000, delay: 1000 })
    // a change applies to the kept step
    map.map!.routes![1]!.duration = 3000
    rebuildMap({}, map, GEO)
    expect(part(map, 'Route: Rome → Cairo').animation).toMatchObject({
      duration: 3000,
      delay: 1000,
    })
    expect(part(map, 'Route: Rome → Cairo').id).toBe(second.id)
  })

  it("values fill the countries on the theme's scale with a legend", () => {
    const map = trip({ values: { FRA: 10, ITA: 50, BRA: 30 } })
    const names = all(map).map((c) => c.name)
    const land = names.indexOf('Land')
    expect(names.indexOf('Values 1')).toBeGreaterThan(land)
    const c = themeOf({}).colors
    const lowest = part(map, 'Values 1') as ShapeElement
    const highest = part(map, `Values ${names.filter((n) => n?.startsWith('Values ')).length}`)
    // towards the land colour, lowered until it stands out (the test below)
    expect(lowest.fill).not.toBe(c.accent1)
    expect(lowest.fill).not.toBe(mixColors(c.accent1, c.lt1, 0.8))
    expect((highest as ShapeElement).fill).toBe(c.accent1)
    expect(lowest.animation).toMatchObject({ effect: 'fade' })
    const legend = part(map, 'Legend') as GroupElement
    expect(legend.type).toBe('group')
    expect(legend.y + legend.height).toBeLessThanOrEqual(map.height)
    expect(JSON.stringify(legend.children)).toContain('10')
  })

  it('a full map survives save and reopen', () => {
    const doc = createDocument({ width: 1200, height: 700 })
    doc.pages[0]!.elements = [
      trip({
        camera: [{ view: 'world' }, { view: { lat: 41.9, lon: 12.5, zoom: 6 }, at: 0 }],
        routes: [
          {
            from: 'Paris',
            to: 'Rome',
            color: '#00ff00',
            width: 3,
            dash: 'dotted',
            arrow: true,
            duration: 2000,
            delay: 100,
            vehicle: 'ship',
          },
        ],
        values: { FRA: 1, ITA: 2 },
      }),
    ]
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0]!.elements[0]).toEqual(doc.pages[0]!.elements[0])
  })

  it("a world map's land keeps its long path through save and reopen", () => {
    const doc = createDocument({ width: 1200, height: 700 })
    const map = trip()
    const land = part(map, 'Land') as ShapeElement
    // the real data's world land is ~110,000 characters
    land.path = 'M0 0' + 'L12.34 56.78'.repeat(10000) + 'Z'
    doc.pages[0]!.elements = [map]
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements[0] as GroupElement
    expect((part(back, 'Land') as ShapeElement).path).toBe(land.path)
  })
})

describe('map layout', () => {
  const box = { x: 100, y: 50, width: 1000, height: 500 }
  const texts = (g: GroupElement) =>
    all(g)
      .flatMap((c) => (c.type === 'group' ? c.children : [c]))
      .filter((c) => c.type === 'text')

  it("a rebuild keeps the map's box", () => {
    const map = createMap({}, GEO, { region: 'world' }, box)
    map.map!.region = { country: 'FRA' }
    map.map!.places = [{ name: 'Paris', lat: 48.86, lon: 2.35 }]
    rebuildMap({}, map, GEO)
    expect({ x: map.x, y: map.y, width: map.width, height: map.height }).toEqual(box)
    // France's frame widened to the box's aspect, centred: Paris well inside
    const paris = part(map, 'Marker: Paris')
    expect(paris.x).toBeGreaterThan(300)
    expect(paris.x).toBeLessThan(700)
    expect(paris.y).toBeGreaterThan(0)
    expect(paris.y).toBeLessThan(250)
  })

  it("a map's font is one we ship", () => {
    const font = (doc: Parameters<typeof createMap>[0]) => {
      const places = [{ name: 'Paris', lat: 48.86, lon: 2.35 }]
      const map = createMap(doc, GEO, { region: 'world', places }, box)
      return (part(map, 'Label: Paris') as TextElement).fontFamily
    }
    // Office's minor font is Calibri, which we neither serve nor embed
    expect(themeOf({}).fonts.minor).toBe('Calibri')
    expect(font({})).toBe('Inter')
    const theme = structuredClone(themeOf({}))
    theme.fonts.minor = 'Noto Sans'
    expect(font({ theme })).toBe('Noto Sans')
    expect(
      font({
        fonts: {
          embed: true,
          files: [{ family: 'Calibri', style: 'regular', src: 'data:font/ttf;base64,' }],
        },
      }),
    ).toBe('Calibri')
  })

  it('the lowest value step stands out from water and land', () => {
    const map = trip({ values: { FRA: 10, ITA: 50, BRA: 30 } })
    const colors = mapColors({}, map.map!)
    const lowest = (part(map, 'Values 1') as ShapeElement).fill as string
    expect(contrastRatio(lowest, colors.water)).toBeGreaterThanOrEqual(1.25)
    expect(contrastRatio(lowest, colors.land)).toBeGreaterThanOrEqual(1.25)
    expect((part(map, 'Values 3') as ShapeElement).fill).toBe(colors.highlight)
  })

  it("a video legend keeps the motion checker's label size", () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    const map = createMap(doc, GEO, { region: 'world', values: { FRA: 1, ITA: 2 } }, box)
    const legend = part(map, 'Legend') as GroupElement
    const sizes = legend.children.flatMap((c) => (c.type === 'text' ? [c.fontSize] : []))
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(28)
    // rows do not overlap
    const ys = legend.children.filter((c) => c.type === 'text').map((c) => [c.y, c.y + c.height])
    ys.sort((a, b) => a[0]! - b[0]!)
    for (let i = 1; i < ys.length; i++) expect(ys[i]![0]).toBeGreaterThanOrEqual(ys[i - 1]![1]!)
    expect(legend.y + legend.height).toBeLessThanOrEqual(map.height)
  })

  it('labels that would overlap move aside or drop, their markers kept', () => {
    // Lyon first in the list, but Paris is the larger city: Paris keeps its place
    const map = createMap(
      {},
      GEO,
      {
        region: 'world',
        places: [
          { name: 'Lyon', lat: 45.76, lon: 4.84 },
          { name: 'Paris', lat: 48.86, lon: 2.35 },
          { name: 'Versailles', lat: 48.8, lon: 2.13 },
        ],
      },
      box,
    )
    for (const name of ['Lyon', 'Paris', 'Versailles'])
      expect(part(map, `Marker: ${name}`)).toBeDefined()
    // Paris is placed first; the smaller places make way or lose their labels
    expect(part(map, 'Label: Paris')).toBeDefined()
    const labels = texts(map)
    expect(labels.length).toBeLessThan(3)
    for (const a of labels)
      for (const b of labels) {
        if (a === b) continue
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y
        expect(apart, `${a.name} and ${b.name}`).toBe(true)
      }
  })
})
