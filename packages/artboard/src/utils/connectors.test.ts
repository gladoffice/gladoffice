// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Page } from '../types'
import {
  lineCapSvg,
  connectionSites,
  connectorBox,
  connectorEnds,
  connectorPath,
  connectorSvg,
  connectorsToRoute,
  nearestSite,
  routeConnectors,
} from './connectors'
import { createLine, createShape } from './factory'

const page = (...elements: Page['elements']): Page => ({ id: 'p', elements }) as Page

describe('connectors', () => {
  it('run between their box corners; flips swap the corners', () => {
    const box = connectorBox({ x: 300, y: 50 }, { x: 100, y: 150 })
    expect(box).toEqual({ x: 100, y: 50, width: 200, height: 100, flipH: true, flipV: false })
    const el = createLine({
      ...box,
      connector: { kind: 'straight', flipH: true },
    })
    expect(connectorEnds(el)).toEqual({ start: { x: 300, y: 50 }, end: { x: 100, y: 150 } })
  })

  it('a thin line of a file has the arrow ends of a 2 pt line', () => {
    const head = (strokeWidth: number) => {
      const el = createLine({ x: 0, y: 0, width: 200, height: 0, connector: { kind: 'straight' } })
      const svg = connectorSvg({
        ...el,
        strokeWidth,
        endCap: 'triangle',
        endCapSize: { length: 3, width: 3 },
      })
      return /<path d="(M-[^"]*Z)"/.exec(svg)![1]
    }
    // 2 px are 1 pt: three times 4 px, then three times the line
    expect(head(1)).toBe('M-12 -6L0 0L-12 6Z')
    expect(head(4)).toBe(head(1))
    expect(head(6)).toBe('M-18 -9L0 0L-18 9Z')
  })

  it('elbow connectors bend halfway; curved ones leave and arrive level', () => {
    const base = { x: 0, y: 0, width: 200, height: 100 }
    expect(connectorPath(createLine({ ...base, connector: { kind: 'elbow' } }))).toBe(
      'M0 0H100V100H200',
    )
    expect(connectorPath(createLine({ ...base, connector: { kind: 'curved' } }))).toBe(
      'M0 0C100 0 100 100 200 100',
    )
    expect(
      connectorPath(createLine({ ...base, connector: { kind: 'elbow', vertical: true } })),
    ).toBe('M0 0V50H200V100')
  })

  it("a rectangle's sites are the middles of its top, left, bottom and right sides", () => {
    const sites = connectionSites(createShape({ x: 0, y: 0, width: 100, height: 50 }))
    expect(sites).toEqual([
      { x: 50, y: 0 },
      { x: 0, y: 25 },
      { x: 50, y: 50 },
      { x: 100, y: 25 },
    ])
  })

  it('glued ends follow their shapes; a deleted shape lets go', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ id: 'b', x: 300, y: 200, width: 100, height: 100 })
    const line = createLine({
      id: 'c',
      connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    const p = page(a, b, line)
    routeConnectors(p)
    expect(connectorEnds(line)).toEqual({ start: { x: 100, y: 50 }, end: { x: 300, y: 250 } })
    // b moves up and left of a: the connector flips
    b.x = -400
    b.y = -300
    routeConnectors(p)
    expect(connectorEnds(line)).toEqual({ start: { x: 100, y: 50 }, end: { x: -400, y: -250 } })
    expect(line.connector).toMatchObject({ flipH: true, flipV: true })
    p.elements = [a, line]
    routeConnectors(p)
    expect(line.connector!.end).toBeUndefined()
    expect(connectorEnds(line).end).toEqual({ x: -400, y: -250 })
  })

  it('only connectors glued to changed elements are rerouted', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ id: 'b', x: 300, y: 0, width: 100, height: 100 })
    const c = createShape({ id: 'c', x: 600, y: 0, width: 100, height: 100 })
    const ab = createLine({
      id: 'ab',
      connector: { kind: 'straight', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    const bc = createLine({
      id: 'bc',
      connector: { kind: 'straight', start: { id: 'b', site: 3 }, end: { id: 'c', site: 1 } },
    })
    const was = page(a, b, c, ab, bc)
    routeConnectors(was)
    // nothing changed: nothing to route
    expect([...connectorsToRoute(was, page(a, b, c, ab, bc))]).toEqual([])
    // c is edited (a new object, as immer makes it): only the connector glued to it
    const c2 = { ...c, x: 700 }
    const now = page(a, b, c2, ab, bc)
    expect([...connectorsToRoute(was, now)]).toEqual(['bc'])
    // a deleted element: its connector lets go; a changed connector routes itself
    expect([...connectorsToRoute(was, page(b, c, ab, bc))]).toEqual(['ab'])
    const ab2 = { ...ab }
    expect([...connectorsToRoute(was, page(a, b, c, ab2, bc))]).toEqual(['ab'])
    // routing only those leaves the others as they are
    const stale = { ...ab, x: 999 }
    const p = page(a, b, c2, stale, bc)
    routeConnectors(p, new Set(['bc']))
    expect(stale.x).toBe(999)
    expect(connectorEnds(bc).end).toEqual({ x: 700, y: 50 })
  })

  it('an end snaps to the nearest site within reach, never to itself', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 100 })
    const line = createLine({ id: 'c', connector: { kind: 'straight' } })
    const p = page(a, line)
    expect(nearestSite(p, { x: 104, y: 52 }, 12, 'c')).toMatchObject({ id: 'a', site: 3 })
    expect(nearestSite(p, { x: 140, y: 52 }, 12, 'c')).toBeNull()
  })
})

describe('plain line caps', () => {
  it('a plain line draws its caps with their tips at its ends, pointing out', () => {
    // an arrow at the end of a 200 px line: its tip on the end, its wings 20 px back
    expect(lineCapSvg('arrow', 200, 10, 1, 20, 2, '#000000')).toBe(
      '<path d="M180 0L200 10L180 20" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    )
    // at the start it points the other way
    expect(lineCapSvg('triangle', 0, 10, -1, 20, 2, '#000000')).toBe(
      '<path d="M20 1L0 10L20 19Z" fill="#000000"/>',
    )
    expect(lineCapSvg('none', 0, 10, -1, 20, 2, '#000000')).toBe('')
    // a stroke from a file cannot break out of its attribute
    expect(lineCapSvg('circle', 0, 10, -1, 20, 2, '"><script>')).not.toMatch(/[<>]script/)
  })

  it('a bend outside its ends stays outside when one end moves', () => {
    const a = createShape({ x: 200, y: 0, width: 100, height: 50 })
    const b = createShape({ x: 200, y: 200, width: 100, height: 50 })
    const line = createLine({
      connector: {
        kind: 'elbow',
        bend: -40,
        start: { id: b.id, site: 1 },
        end: { id: a.id, site: 1 },
      },
    })
    Object.assign(line, { x: 200, y: 25, width: 1, height: 200 })
    const lane = () => {
      const { start, end } = connectorEnds(line)
      return start.x + (end.x - start.x) * line.connector!.bend!
    }
    const p = page(a, b, line)
    routeConnectors(p)
    const before = lane()
    a.x -= 100
    routeConnectors(p)
    expect(before).toBeLessThan(200)
    expect(100 - lane()).toBeCloseTo(200 - before, 0)
  })
})
