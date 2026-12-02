// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ImageElement, Page, ShapeElement, TextElement } from '../types'
import { createImage, createShape, createText } from './factory'
import { arrangeHoneycomb, HEX_RATIO, hiveCells } from './honeycomb'

const centre = (c: { x: number; y: number; size: number }) => ({
  x: c.x + c.size / 2,
  y: c.y + c.size / 2,
})
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)

describe('honeycomb placement (docs/spec/agent-editors.md, Layout helper)', () => {
  it('cells of a hive interlock with the gap between edges', () => {
    for (const gap of [0, 8, 30]) {
      const cells = hiveCells(7, 3, gap, { x: 40, y: 60, width: 600 })
      const h = cells[0]!.size * HEX_RATIO
      // a row's neighbours touch along a slanted edge, a column's along a flat one: their
      // centres are a hexagon's height plus the gap apart
      expect(dist(centre(cells[0]!), centre(cells[1]!))).toBeCloseTo(h + gap, 1)
      expect(dist(centre(cells[1]!), centre(cells[2]!))).toBeCloseTo(h + gap, 1)
      expect(dist(centre(cells[0]!), centre(cells[3]!))).toBeCloseTo(h + gap, 1)
      // every second cell of a row sits half a row lower
      expect(cells[1]!.y - cells[0]!.y).toBeCloseTo((h + gap) / 2, 1)
      expect(cells[2]!.y).toBeCloseTo(cells[0]!.y, 5)
      expect(cells[0]).toMatchObject({ x: 40, y: 60 })
    }
  })

  it("a hive fits the box width, and a given box's height", () => {
    const wide = hiveCells(6, 3, 10, { x: 0, y: 0, width: 900 })
    const right = Math.max(...wide.map((c) => c.x + c.size))
    expect(right).toBeCloseTo(900, 1)
    const short = hiveCells(6, 3, 10, { x: 0, y: 0, width: 900, height: 300 })
    const bottom = Math.max(...short.map((c) => c.y + c.size))
    expect(bottom).toBeLessThanOrEqual(300.01)
    expect(short[0]!.size).toBeLessThan(wide[0]!.size)
  })

  it('cuts pictures and shapes to hexagons, centres the rest, and groups them in order', () => {
    const pic = Object.assign(createImage({ src: 'x.png', x: 0, y: 0, width: 50, height: 80 }), {
      id: 'p',
    })
    const box = Object.assign(createShape({ x: 300, y: 0, width: 60, height: 60 }), { id: 's' })
    const label = Object.assign(createText({ text: 'Hi', x: 600, y: 0, width: 40, height: 20 }), {
      id: 't',
    })
    const page = { id: 'pg', background: '#fff', elements: [label, box, pic] } as Page
    const group = arrangeHoneycomb(page, ['p', 's', 't'], { columns: 3, gap: 0 }, 'hive')!
    expect(page.elements.map((e) => e.id)).toEqual(['hive'])
    expect(group.honeycomb).toEqual({ columns: 3, gap: 0 })
    expect(group.children.map((c) => c.id)).toEqual(['p', 's', 't'])
    const [p, s, t] = group.children as [ImageElement, ShapeElement, TextElement]
    expect(p.mask).toBe('hexagon')
    expect(s.shapeId).toBe('hexagon')
    expect([p.width, p.height]).toEqual([s.width, s.height])
    expect(p.width).toBe(p.height)
    // the text keeps its size in the middle of its cell
    expect([t.width, t.height]).toEqual([40, 20])
    expect(arrangeHoneycomb(page, ['hive'], {}, 'x')).toBeNull()
  })
})
