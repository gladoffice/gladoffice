// SPDX-License-Identifier: Apache-2.0
// The Layers panel's tree model (docs/spec/editors.md, Layers panel).
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement } from '../../types'
import { createShape } from '../../utils/factory'
import {
  flattenLayers,
  moveAmongSiblings,
  panToShow,
  rangeIds,
  reveal,
  scrollToShow,
  visibleWindow,
} from './layersTree'

const box = (id: string): CanvasElement => ({ ...createShape({ shapeId: 'rect' }), id })
const group = (id: string, children: CanvasElement[]): GroupElement => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  children,
})

// paint order: a (bottom), g [b, inner [c, d]], e (top)
const page = (): CanvasElement[] => [
  box('a'),
  group('g', [box('b'), group('inner', [box('c'), box('d')])]),
  box('e'),
]
const ids = (rows: { el: CanvasElement }[]) => rows.map((r) => r.el.id)

describe('layers tree', () => {
  it("the tree lists the topmost element first and a group's children under it", () => {
    const rows = flattenLayers(page(), new Set(['g', 'inner']))
    expect(ids(rows)).toEqual(['e', 'g', 'inner', 'd', 'c', 'b', 'a'])
    expect(rows.map((r) => r.depth)).toEqual([0, 0, 1, 2, 2, 1, 0])
    expect(rows.map((r) => r.parentId)).toEqual([null, null, 'g', 'inner', 'inner', 'g', null])
    expect(rows.find((r) => r.el.id === 'g')).toMatchObject({ branch: true, expanded: true })
    expect(rows.find((r) => r.el.id === 'b')).toMatchObject({ branch: false, expanded: false })
  })

  it('a collapsed group hides its children', () => {
    expect(ids(flattenLayers(page(), new Set()))).toEqual(['e', 'g', 'a'])
    // an expanded group inside a collapsed one stays hidden
    expect(ids(flattenLayers(page(), new Set(['inner'])))).toEqual(['e', 'g', 'a'])
    expect(ids(flattenLayers(page(), new Set(['g'])))).toEqual(['e', 'g', 'inner', 'b', 'a'])
  })

  it('revealing an element expands every group around it', () => {
    const open = reveal(page(), new Set(['x']), ['c'])
    expect([...open].sort()).toEqual(['g', 'inner', 'x'])
    expect(ids(flattenLayers(page(), open))).toContain('c')
    // a top-level element and an unknown id need nothing
    expect([...reveal(page(), new Set(), ['a', 'nope'])]).toEqual([])
  })

  it('revealing what is already shown keeps the same set', () => {
    const open = new Set(['g', 'inner'])
    expect(reveal(page(), open, ['d', 'b', 'e'])).toBe(open)
  })

  it('shift selects the shown rows between the anchor and the row', () => {
    const rows = flattenLayers(page(), new Set(['g', 'inner']))
    expect(rangeIds(rows, 'd', 'b')).toEqual(['d', 'c', 'b'])
    expect(rangeIds(rows, 'b', 'd')).toEqual(['d', 'c', 'b'])
    // an anchor no longer shown: the row alone
    expect(rangeIds(flattenLayers(page(), new Set()), 'd', 'a')).toEqual(['a'])
  })

  it('moving rows keeps them among their siblings', () => {
    // stored bottom first; the panel shows d, c, b, a (topmost first)
    const kids = ['a', 'b', 'c', 'd']
    expect(moveAmongSiblings(kids, ['a'], 'd', 'above')).toEqual(['b', 'c', 'd', 'a'])
    expect(moveAmongSiblings(kids, ['d'], 'a', 'below')).toEqual(['d', 'a', 'b', 'c'])
    expect(moveAmongSiblings(kids, ['b', 'd'], 'c', 'below')).toEqual(['a', 'b', 'd', 'c'])
    // onto itself, or a row of another parent: unchanged
    expect(moveAmongSiblings(kids, ['b'], 'b', 'above')).toEqual(kids)
    expect(moveAmongSiblings(kids, ['b'], 'zz', 'above')).toEqual(kids)
  })

  it('only the rows in view are drawn', () => {
    // 1000 rows of 28 px, a 280 px view scrolled to row 100, 5 rows around
    expect(visibleWindow(2800, 280, 28, 1000, 5)).toEqual({ start: 95, end: 115 })
    expect(visibleWindow(0, 280, 28, 1000, 5)).toEqual({ start: 0, end: 15 })
    expect(visibleWindow(27_720, 280, 28, 1000, 5)).toEqual({ start: 985, end: 1000 })
    expect(visibleWindow(0, 0, 28, 0, 5)).toEqual({ start: 0, end: 0 })
  })

  it('the panel scrolls only to a row out of view', () => {
    expect(scrollToShow(3, 28, 0, 280)).toBeNull()
    // below the view: centred
    expect(scrollToShow(50, 28, 0, 280)).toBe(50 * 28 - 140 + 14)
    // above it: centred, never below 0
    expect(scrollToShow(1, 28, 500, 280)).toBe(0)
  })

  it('the canvas pans only to an element out of view', () => {
    const view = { width: 1000, height: 800 }
    const r = { x: 100, y: 100, width: 50, height: 50 }
    expect(panToShow(r, 1, { x: 0, y: 0 }, view)).toBeNull()
    // far down a long page: the y axis centres it, x stays
    const far = { x: 100, y: 5000, width: 50, height: 50 }
    expect(panToShow(far, 0.5, { x: 20, y: 0 }, view)).toEqual({ x: 20, y: 400 - 5025 * 0.5 })
    // taller than the view: its top shows
    const tall = { x: 100, y: 3000, width: 50, height: 2000 }
    expect(panToShow(tall, 1, { x: 0, y: 0 }, view)).toEqual({ x: 0, y: 48 - 3000 })
  })
})
